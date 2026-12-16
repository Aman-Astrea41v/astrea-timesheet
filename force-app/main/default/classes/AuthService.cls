public without sharing class AuthService {
    private static final String COMPANY_EMAIL_REGEX = '^[a-z0-9._%+-]+@astreait\\.com$';
    private static final String GENERIC_LOGIN_ERROR =
        'Invalid credentials or account is unavailable. Please check your email and password or contact an administrator.';
    private static final String GENERIC_RESET_RESPONSE =
        'If an eligible @astreait.com account exists, a password reset link has been sent.';
    private static final String GENERIC_RATE_LIMIT_ERROR =
        'Too many requests. Please wait a moment and try again.';
    private static final String GENERIC_LOCK_CONTENTION_ERROR =
        'Unable to complete sign-in right now. Please try again in a moment.';
    private static final Integer RATE_SHARDS = 4;
    private static final Integer RESET_FLOOD_COOLDOWN_SECONDS = 120;

    @TestVisible
    private static Boolean simulateLoginLockFailure = false;
    @TestVisible
    private static Boolean simulateRateBucketLockFailure = false;
    @TestVisible
    private static Boolean simulateConcurrentPasswordChange = false;
    @TestVisible
    private static Boolean simulateConcurrentDeactivation = false;

    public class EmployeeSummaryDTO {
        @AuraEnabled public Id id;
        @AuraEnabled public String name;
        @AuraEnabled public String firstName;
        @AuraEnabled public String lastName;
        @AuraEnabled public String email;
        @AuraEnabled public String role;
        @AuraEnabled public String approvalStatus;
        @AuraEnabled public Boolean active;
        @AuraEnabled public Boolean isCredentialActive;
        @AuraEnabled public Boolean isAdmin;
        @AuraEnabled public Boolean isTeamLead;
    }

    public class LoginResponse {
        @AuraEnabled public Boolean success;
        @AuraEnabled public String message;
        @AuraEnabled public String sessionToken;
        @AuraEnabled public String portalType;
        @AuraEnabled public EmployeeSummaryDTO employee;
    }

    public class SessionResponse {
        @AuraEnabled public Boolean valid;
        @AuraEnabled public String portalType;
        @AuraEnabled public EmployeeSummaryDTO employee;
    }

    public class ActionResult {
        @AuraEnabled public Boolean success;
        @AuraEnabled public String message;
        public ActionResult(Boolean success, String message) {
            this.success = success;
            this.message = message;
        }
    }

    public static String normalizeEmail(String email) {
        return email == null ? '' : email.trim().toLowerCase();
    }

    public static Boolean isValidCompanyEmail(String normalizedEmail) {
        if (String.isBlank(normalizedEmail)) {
            return false;
        }
        return Pattern.matches(COMPANY_EMAIL_REGEX, normalizedEmail);
    }

    public static EmployeeSummaryDTO toSummaryDTO(Employee__c emp) {
        EmployeeSummaryDTO dto = new EmployeeSummaryDTO();
        dto.id = emp.Id;
        dto.name = emp.Name;
        dto.firstName = emp.First_Name__c;
        dto.lastName = emp.Last_Name__c;
        dto.email = emp.Email__c;
        dto.role = String.isNotBlank(emp.Role__c) ? emp.Role__c : 'Employee';
        dto.approvalStatus = emp.Approval_Status__c;
        dto.active = emp.Active__c;
        dto.isCredentialActive = emp.Is_Credential_Active__c;
        dto.isAdmin = (dto.role == 'Admin');
        dto.isTeamLead = (dto.role == 'Team Lead');
        return dto;
    }

    public static EmployeeSummaryDTO toSummaryDTO(AuthzService.AuthContext ctx) {
        EmployeeSummaryDTO dto = new EmployeeSummaryDTO();
        dto.id = ctx.employeeId;
        dto.name = ctx.fullName;
        dto.firstName = ctx.firstName;
        dto.lastName = ctx.lastName;
        dto.email = ctx.email;
        dto.role = ctx.role;
        dto.approvalStatus = 'Approved';
        dto.active = true;
        dto.isCredentialActive = true;
        dto.isAdmin = ctx.isAdmin;
        dto.isTeamLead = ctx.isTeamLead;
        return dto;
    }

    public static Boolean consumeRequestRateLimit(String actionType, String keyHint) {
        AppConfigService.SecurityConfig cfg = AppConfigService.getSecurityConfig();
        Integer shard = String.isBlank(keyHint)
            ? 0
            : (keyHint.hashCode() & (RATE_SHARDS - 1));
        String bucketKey = actionType + '_' + String.valueOf(shard);
        Datetime now = TimeZoneUtil.now();

        List<Auth_Rate_Bucket__c> buckets;
        try {
            if (System.Test.isRunningTest() && simulateRateBucketLockFailure) {
                throw new QueryException('Record Currently Unavailable');
            }
            buckets = [
                SELECT Id, Bucket_Key__c, Window_Start__c, Request_Count__c
                FROM Auth_Rate_Bucket__c
                WHERE Bucket_Key__c = :bucketKey
                LIMIT 1
                FOR UPDATE
            ];
        } catch (QueryException qex) {
            return false;
        }

        Auth_Rate_Bucket__c bucket;
        if (buckets.isEmpty()) {
            bucket = new Auth_Rate_Bucket__c(
                Bucket_Key__c = bucketKey,
                Window_Start__c = now,
                Request_Count__c = 1
            );
            try {
                insert bucket;
                return true;
            } catch (DmlException ex) {
                try {
                    buckets = [
                        SELECT Id, Bucket_Key__c, Window_Start__c, Request_Count__c
                        FROM Auth_Rate_Bucket__c
                        WHERE Bucket_Key__c = :bucketKey
                        LIMIT 1
                        FOR UPDATE
                    ];
                } catch (QueryException qex) {
                    return false;
                }
                if (buckets.isEmpty()) {
                    return false;
                }
                bucket = buckets[0];
            }
        } else {
            bucket = buckets[0];
        }

        Boolean inWindow =
            bucket.Window_Start__c != null &&
            bucket.Window_Start__c.addSeconds(cfg.requestWindowSeconds) > now;

        if (inWindow) {
            Integer currentCount = bucket.Request_Count__c == null
                ? 0
                : Integer.valueOf(bucket.Request_Count__c);
            if (currentCount >= cfg.maxRequestsPerWindow) {
                return false;
            }
            bucket.Request_Count__c = currentCount + 1;
        } else {
            bucket.Window_Start__c = now;
            bucket.Request_Count__c = 1;
        }
        update bucket;
        return true;
    }

    public static LoginResponse login(String email, String password) {
        LoginResponse res = new LoginResponse();
        res.success = false;

        String normalizedEmail = normalizeEmail(email);
        if (!isValidCompanyEmail(normalizedEmail) || String.isEmpty(password)) {
            res.message = GENERIC_LOGIN_ERROR;
            return res;
        }

        if (!consumeRequestRateLimit('LOGIN', normalizedEmail)) {
            res.message = GENERIC_RATE_LIMIT_ERROR;
            return res;
        }

        // Read candidate without holding a row lock across expensive PBKDF2 hashing (~3.2s)
        List<Employee__c> candidates = [
            SELECT
                Id,
                Name,
                First_Name__c,
                Last_Name__c,
                Email__c,
                Normalized_Email__c,
                Role__c,
                Approval_Status__c,
                Active__c,
                Is_Credential_Active__c,
                Password_Hash__c,
                Password_Salt__c,
                Hash_Version__c,
                Failed_Login_Attempts__c,
                Locked_Until__c
            FROM Employee__c
            WHERE Normalized_Email__c = :normalizedEmail OR Email__c = :normalizedEmail
            LIMIT 1
        ];

        if (candidates.isEmpty()) {
            res.message = GENERIC_LOGIN_ERROR;
            return res;
        }

        Employee__c snapshot = candidates[0];
        Datetime now = TimeZoneUtil.now();

        // Reject ineligible or cooled-down accounts before running expensive PBKDF2 hashing
        if (
            snapshot.Active__c != true ||
            snapshot.Approval_Status__c != 'Approved' ||
            snapshot.Is_Credential_Active__c != true ||
            String.isBlank(snapshot.Password_Hash__c) ||
            (snapshot.Locked_Until__c != null && snapshot.Locked_Until__c > now)
        ) {
            res.message = GENERIC_LOGIN_ERROR;
            return res;
        }

        String expectedHash = snapshot.Password_Hash__c;
        String expectedSalt = snapshot.Password_Salt__c;
        String expectedVersion = snapshot.Hash_Version__c;

        Boolean validPassword = PasswordHasher.verifyPassword(
            password,
            expectedHash,
            expectedSalt,
            expectedVersion
        );

        if (System.Test.isRunningTest() && (simulateConcurrentPasswordChange || simulateConcurrentDeactivation)) {
            Employee__c raceEmp = new Employee__c(Id = snapshot.Id);
            if (simulateConcurrentPasswordChange) {
                raceEmp.Password_Hash__c = PasswordHasher.sha256Hex('concurrent-rotated-hash');
            }
            if (simulateConcurrentDeactivation) {
                raceEmp.Active__c = false;
            }
            update raceEmp;
        }

        // Acquire short-lived row lock only for state verification, counter update, and session rotation
        Employee__c emp;
        try {
            if (System.Test.isRunningTest() && simulateLoginLockFailure) {
                throw new QueryException('Record Currently Unavailable');
            }
            List<Employee__c> lockedCandidates = [
                SELECT
                    Id,
                    Name,
                    First_Name__c,
                    Last_Name__c,
                    Email__c,
                    Normalized_Email__c,
                    Role__c,
                    Approval_Status__c,
                    Active__c,
                    Is_Credential_Active__c,
                    Password_Hash__c,
                    Password_Salt__c,
                    Hash_Version__c,
                    Failed_Login_Attempts__c,
                    Locked_Until__c
                FROM Employee__c
                WHERE Id = :snapshot.Id
                LIMIT 1
                FOR UPDATE
            ];
            if (lockedCandidates.isEmpty()) {
                res.message = GENERIC_LOGIN_ERROR;
                return res;
            }
            emp = lockedCandidates[0];
        } catch (QueryException qex) {
            res.message = GENERIC_LOCK_CONTENTION_ERROR;
            return res;
        }

        Datetime lockNow = TimeZoneUtil.now();

        // Re-check eligibility and credential triplet under lock to prevent TOCTOU races
        if (
            emp.Active__c != true ||
            emp.Approval_Status__c != 'Approved' ||
            emp.Is_Credential_Active__c != true ||
            String.isBlank(emp.Password_Hash__c) ||
            (emp.Locked_Until__c != null && emp.Locked_Until__c > lockNow)
        ) {
            res.message = GENERIC_LOGIN_ERROR;
            return res;
        }

        if (
            emp.Password_Hash__c != expectedHash ||
            emp.Password_Salt__c != expectedSalt ||
            emp.Hash_Version__c != expectedVersion
        ) {
            res.message = GENERIC_LOCK_CONTENTION_ERROR;
            return res;
        }

        if (!validPassword) {
            Integer failures = (emp.Failed_Login_Attempts__c == null)
                ? 1
                : Integer.valueOf(emp.Failed_Login_Attempts__c) + 1;
            emp.Failed_Login_Attempts__c = failures;
            emp.Locked_Until__c = computeCooldownUntil(lockNow, failures);
            update emp;
            res.message = GENERIC_LOGIN_ERROR;
            return res;
        }

        AppConfigService.SecurityConfig cfg = AppConfigService.getSecurityConfig();
        revokeEmployeeSessionsInternal(emp.Id, 'New login');

        String rawToken = PasswordHasher.generateSecureTokenHex();
        String tokenDigest = PasswordHasher.sha256Hex(rawToken);

        Employee_Session__c sessionRec = new Employee_Session__c(
            Employee__c = emp.Id,
            Token_Digest__c = tokenDigest,
            Active_Employee_Key__c = String.valueOf(emp.Id),
            Issued_At__c = lockNow,
            Last_Activity_At__c = lockNow,
            Expires_At__c = lockNow.addHours(cfg.absoluteHours),
            Is_Revoked__c = false
        );
        insert sessionRec;

        emp.Failed_Login_Attempts__c = 0;
        emp.Locked_Until__c = null;
        emp.Last_Login__c = lockNow;
        update emp;

        EmployeeSummaryDTO summary = toSummaryDTO(emp);
        res.success = true;
        res.message = 'Login successful.';
        res.sessionToken = rawToken;
        res.portalType = summary.isAdmin ? 'admin' : 'employee';
        res.employee = summary;
        return res;
    }

    @TestVisible
    private static Datetime computeCooldownUntil(Datetime now, Integer failedAttempts) {
        if (failedAttempts <= 3) {
            return null;
        }
        if (failedAttempts == 4) {
            return now.addSeconds(30);
        }
        if (failedAttempts == 5) {
            return now.addMinutes(2);
        }
        if (failedAttempts == 6) {
            return now.addMinutes(10);
        }
        return now.addMinutes(30);
    }

    public static ActionResult registerEmployee(
        String firstName,
        String lastName,
        String email,
        String password
    ) {
        String cleanFirst = firstName == null ? '' : firstName.trim();
        String cleanLast = lastName == null ? '' : lastName.trim();
        String normalizedEmail = normalizeEmail(email);

        if (String.isBlank(cleanFirst) || String.isBlank(cleanLast)) {
            return new ActionResult(false, 'First name and last name are required.');
        }
        if (cleanFirst.length() > 20 || cleanLast.length() > 20) {
            return new ActionResult(false, 'First name and last name must be 20 characters or fewer.');
        }
        if (!isValidCompanyEmail(normalizedEmail)) {
            return new ActionResult(false, 'Registration requires a valid @astreait.com email address.');
        }

        try {
            PasswordHasher.validateNewPasswordPolicy(password);
        } catch (PasswordHasher.PasswordPolicyException ex) {
            return new ActionResult(false, ex.getMessage());
        }

        if (!consumeRequestRateLimit('SIGNUP', normalizedEmail)) {
            return new ActionResult(false, GENERIC_RATE_LIMIT_ERROR);
        }

        List<Employee__c> existing = [
            SELECT Id
            FROM Employee__c
            WHERE Normalized_Email__c = :normalizedEmail OR Email__c = :normalizedEmail
            LIMIT 1
        ];
        if (!existing.isEmpty()) {
            return new ActionResult(false, 'An account with this email address already exists.');
        }

        PasswordHasher.HashResult hashed = PasswordHasher.hashPassword(password);
        String fullName = (cleanFirst + ' ' + cleanLast).trim();

        Employee__c emp = new Employee__c(
            Name = fullName,
            First_Name__c = cleanFirst,
            Last_Name__c = cleanLast,
            Email__c = normalizedEmail,
            Normalized_Email__c = normalizedEmail,
            Role__c = 'Employee',
            Approval_Status__c = 'Pending',
            Active__c = false,
            Is_Credential_Active__c = true,
            Password_Hash__c = hashed.hashHex,
            Password_Salt__c = hashed.saltBase64,
            Hash_Version__c = hashed.hashVersion,
            Failed_Login_Attempts__c = 0
        );

        try {
            insert emp;
        } catch (DmlException ex) {
            return new ActionResult(false, 'Unable to complete registration. The email may already be registered.');
        }

        // Zero emails sent during self-registration
        return new ActionResult(
            true,
            'Registration submitted. Your account is pending administrator verification and approval.'
        );
    }

    public static SessionResponse validateSession(String sessionToken) {
        SessionResponse res = new SessionResponse();
        res.valid = false;
        AuthzService.AuthContext ctx = AuthzService.validateSessionReadOnly(sessionToken);
        if (ctx == null) {
            return res;
        }
        res.valid = true;
        res.employee = toSummaryDTO(ctx);
        res.portalType = ctx.isAdmin ? 'admin' : 'employee';
        return res;
    }

    public static Boolean logout(String sessionToken) {
        if (String.isBlank(sessionToken)) {
            return false;
        }
        String tokenDigest = PasswordHasher.sha256Hex(sessionToken.trim());
        List<Employee_Session__c> sessions = [
            SELECT Id, Is_Revoked__c, Active_Employee_Key__c, Revoked_Reason__c
            FROM Employee_Session__c
            WHERE Token_Digest__c = :tokenDigest
            LIMIT 1
        ];
        if (sessions.isEmpty()) {
            return false;
        }
        Employee_Session__c sess = sessions[0];
        if (sess.Is_Revoked__c != true) {
            sess.Is_Revoked__c = true;
            sess.Active_Employee_Key__c = null;
            sess.Revoked_Reason__c = 'Logout';
            update sess;
        }
        return true;
    }

    public static ActionResult activateAccount(String email, String activationCode, String newPassword) {
        String normalizedEmail = normalizeEmail(email);
        String cleanCode = activationCode == null ? '' : activationCode.trim();
        if (!isValidCompanyEmail(normalizedEmail) || String.isBlank(cleanCode)) {
            return new ActionResult(false, 'Invalid or expired activation credential.');
        }

        try {
            PasswordHasher.validateNewPasswordPolicy(newPassword);
        } catch (PasswordHasher.PasswordPolicyException ex) {
            return new ActionResult(false, ex.getMessage());
        }

        if (!consumeRequestRateLimit('ACTIVATE', normalizedEmail)) {
            return new ActionResult(false, GENERIC_RATE_LIMIT_ERROR);
        }

        List<Employee__c> emps = [
            SELECT Id, Approval_Status__c, Active__c, Is_Credential_Active__c
            FROM Employee__c
            WHERE Normalized_Email__c = :normalizedEmail OR Email__c = :normalizedEmail
            LIMIT 1
            FOR UPDATE
        ];
        if (emps.isEmpty()) {
            return new ActionResult(false, 'Invalid or expired activation credential.');
        }
        Employee__c emp = emps[0];
        if (
            emp.Approval_Status__c != 'Approved' ||
            emp.Active__c != true ||
            emp.Is_Credential_Active__c == true
        ) {
            return new ActionResult(false, 'Invalid or expired activation credential.');
        }

        AppConfigService.SecurityConfig cfg = AppConfigService.getSecurityConfig();
        Datetime now = TimeZoneUtil.now();

        List<Auth_Challenge__c> challenges = [
            SELECT Id, Secret_Digest__c, Expires_At__c, Attempt_Count__c, Is_Consumed__c, Consumed_At__c, CreatedDate
            FROM Auth_Challenge__c
            WHERE
                Employee__c = :emp.Id
                AND Challenge_Type__c = 'Account_Activation'
                AND Is_Consumed__c = false
            FOR UPDATE
        ];
        if (challenges.isEmpty()) {
            return new ActionResult(false, 'Invalid or expired activation credential.');
        }

        Auth_Challenge__c ch = challenges[0];
        for (Auth_Challenge__c candidateCh : challenges) {
            if (candidateCh.CreatedDate != null && (ch.CreatedDate == null || candidateCh.CreatedDate > ch.CreatedDate)) {
                ch = candidateCh;
            }
        }
        Integer attempts = ch.Attempt_Count__c == null ? 0 : Integer.valueOf(ch.Attempt_Count__c);
        if (ch.Expires_At__c <= now || attempts >= cfg.challengeMaxAttempts) {
            ch.Is_Consumed__c = true;
            ch.Consumed_At__c = now;
            update ch;
            return new ActionResult(false, 'Activation credential has expired or exceeded attempt limits.');
        }

        String candidateDigest = PasswordHasher.sha256Hex(cleanCode);
        if (!PasswordHasher.constantTimeEquals(candidateDigest, ch.Secret_Digest__c)) {
            attempts++;
            ch.Attempt_Count__c = attempts;
            if (attempts >= cfg.challengeMaxAttempts) {
                ch.Is_Consumed__c = true;
                ch.Consumed_At__c = now;
            }
            update ch;
            return new ActionResult(false, 'Invalid or expired activation credential.');
        }

        PasswordHasher.HashResult hashed = PasswordHasher.hashPassword(newPassword);
        emp.Password_Hash__c = hashed.hashHex;
        emp.Password_Salt__c = hashed.saltBase64;
        emp.Hash_Version__c = hashed.hashVersion;
        emp.Is_Credential_Active__c = true;
        emp.Password_Reset_Required__c = false;
        emp.Failed_Login_Attempts__c = 0;
        emp.Locked_Until__c = null;
        update emp;

        ch.Is_Consumed__c = true;
        ch.Consumed_At__c = now;
        update ch;

        revokeEmployeeSessionsInternal(emp.Id, 'Account activation');
        return new ActionResult(true, 'Account activated successfully. You may now sign in.');
    }

    public static ActionResult requestPasswordReset(String email) {
        String normalizedEmail = normalizeEmail(email);
        if (!isValidCompanyEmail(normalizedEmail)) {
            return new ActionResult(true, GENERIC_RESET_RESPONSE);
        }

        if (!consumeRequestRateLimit('RESET_REQ', normalizedEmail)) {
            return new ActionResult(false, GENERIC_RATE_LIMIT_ERROR);
        }

        List<Employee__c> emps = [
            SELECT Id, Name, Email__c, Approval_Status__c, Active__c, Is_Credential_Active__c
            FROM Employee__c
            WHERE Normalized_Email__c = :normalizedEmail OR Email__c = :normalizedEmail
            LIMIT 1
            FOR UPDATE
        ];
        if (emps.isEmpty()) {
            return new ActionResult(true, GENERIC_RESET_RESPONSE);
        }

        Employee__c emp = emps[0];
        if (
            emp.Active__c != true ||
            emp.Approval_Status__c != 'Approved' ||
            emp.Is_Credential_Active__c != true
        ) {
            return new ActionResult(true, GENERIC_RESET_RESPONSE);
        }

        Datetime now = TimeZoneUtil.now();
        List<Auth_Challenge__c> existing = [
            SELECT Id, CreatedDate, Is_Consumed__c, Consumed_At__c
            FROM Auth_Challenge__c
            WHERE
                Employee__c = :emp.Id
                AND Challenge_Type__c = 'Password_Reset'
                AND Is_Consumed__c = false
            FOR UPDATE
        ];

        Datetime latestCreated = null;
        for (Auth_Challenge__c oldCh : existing) {
            if (oldCh.CreatedDate != null && (latestCreated == null || oldCh.CreatedDate > latestCreated)) {
                latestCreated = oldCh.CreatedDate;
            }
        }
        if (latestCreated != null && latestCreated.addSeconds(RESET_FLOOD_COOLDOWN_SECONDS) > now) {
            return new ActionResult(true, GENERIC_RESET_RESPONSE);
        }

        for (Auth_Challenge__c oldCh : existing) {
            oldCh.Is_Consumed__c = true;
            oldCh.Consumed_At__c = now;
        }
        if (!existing.isEmpty()) {
            update existing;
        }

        AppConfigService.SecurityConfig cfg = AppConfigService.getSecurityConfig();
        String rawResetToken = PasswordHasher.generateSecureTokenHex();
        String digest = PasswordHasher.sha256Hex(rawResetToken);

        Auth_Challenge__c challenge = new Auth_Challenge__c(
            Employee__c = emp.Id,
            Challenge_Type__c = 'Password_Reset',
            Secret_Digest__c = digest,
            Expires_At__c = now.addMinutes(cfg.resetLinkExpiryMinutes),
            Attempt_Count__c = 0,
            Is_Consumed__c = false
        );
        insert challenge;

        String resetUrl =
            cfg.siteBaseUrl +
            '/?action=resetPassword&token=' +
            EncodingUtil.urlEncode(rawResetToken, 'UTF-8');

        try {
            TSNotification.sendPasswordResetLink(emp.Email__c, emp.Name, resetUrl, cfg.resetLinkExpiryMinutes);
        } catch (Exception ex) {
            // Prevent email deliverability / OrgWideEmail errors from acting as an enumeration oracle
            delete challenge;
        }
        return new ActionResult(true, GENERIC_RESET_RESPONSE);
    }

    public static ActionResult validateResetToken(String rawResetToken) {
        if (String.isBlank(rawResetToken)) {
            return new ActionResult(false, 'Invalid or expired password reset link.');
        }
        String digest = PasswordHasher.sha256Hex(rawResetToken.trim());
        AppConfigService.SecurityConfig cfg = AppConfigService.getSecurityConfig();
        Datetime now = TimeZoneUtil.now();

        List<Auth_Challenge__c> challenges = [
            SELECT
                Id,
                Expires_At__c,
                Attempt_Count__c,
                Is_Consumed__c,
                Employee__r.Active__c,
                Employee__r.Approval_Status__c,
                Employee__r.Is_Credential_Active__c
            FROM Auth_Challenge__c
            WHERE Secret_Digest__c = :digest AND Challenge_Type__c = 'Password_Reset'
            LIMIT 1
        ];
        if (challenges.isEmpty()) {
            return new ActionResult(false, 'Invalid or expired password reset link.');
        }
        Auth_Challenge__c ch = challenges[0];
        Integer attempts = ch.Attempt_Count__c == null ? 0 : Integer.valueOf(ch.Attempt_Count__c);
        Boolean eligible =
            ch.Employee__r != null &&
            ch.Employee__r.Active__c == true &&
            ch.Employee__r.Approval_Status__c == 'Approved' &&
            ch.Employee__r.Is_Credential_Active__c == true;

        if (ch.Is_Consumed__c == true || ch.Expires_At__c <= now || attempts >= cfg.challengeMaxAttempts || !eligible) {
            return new ActionResult(false, 'Invalid or expired password reset link.');
        }
        return new ActionResult(true, 'Reset link verified.');
    }

    public static ActionResult completePasswordReset(String rawResetToken, String newPassword) {
        if (String.isBlank(rawResetToken)) {
            return new ActionResult(false, 'Invalid or expired password reset link.');
        }
        try {
            PasswordHasher.validateNewPasswordPolicy(newPassword);
        } catch (PasswordHasher.PasswordPolicyException ex) {
            return new ActionResult(false, ex.getMessage());
        }

        String trimmedToken = rawResetToken.trim();
        if (!consumeRequestRateLimit('RESET_COMPLETE', trimmedToken)) {
            return new ActionResult(false, GENERIC_RATE_LIMIT_ERROR);
        }

        String digest = PasswordHasher.sha256Hex(trimmedToken);
        AppConfigService.SecurityConfig cfg = AppConfigService.getSecurityConfig();
        Datetime now = TimeZoneUtil.now();

        List<Auth_Challenge__c> challenges = [
            SELECT
                Id,
                Employee__c,
                Expires_At__c,
                Attempt_Count__c,
                Is_Consumed__c,
                Consumed_At__c,
                Employee__r.Id,
                Employee__r.Active__c,
                Employee__r.Approval_Status__c,
                Employee__r.Is_Credential_Active__c
            FROM Auth_Challenge__c
            WHERE Secret_Digest__c = :digest AND Challenge_Type__c = 'Password_Reset'
            LIMIT 1
            FOR UPDATE
        ];
        if (challenges.isEmpty()) {
            return new ActionResult(false, 'Invalid or expired password reset link.');
        }

        Auth_Challenge__c ch = challenges[0];
        Integer attempts = ch.Attempt_Count__c == null ? 0 : Integer.valueOf(ch.Attempt_Count__c);
        Boolean eligible =
            ch.Employee__r != null &&
            ch.Employee__r.Active__c == true &&
            ch.Employee__r.Approval_Status__c == 'Approved' &&
            ch.Employee__r.Is_Credential_Active__c == true;

        if (ch.Is_Consumed__c == true || ch.Expires_At__c <= now || attempts >= cfg.challengeMaxAttempts || !eligible) {
            if (ch.Is_Consumed__c != true) {
                ch.Attempt_Count__c = attempts + 1;
                if (ch.Attempt_Count__c >= cfg.challengeMaxAttempts || ch.Expires_At__c <= now) {
                    ch.Is_Consumed__c = true;
                    ch.Consumed_At__c = now;
                }
                update ch;
            }
            return new ActionResult(false, 'Invalid or expired password reset link.');
        }

        PasswordHasher.HashResult hashed = PasswordHasher.hashPassword(newPassword);
        Employee__c emp = new Employee__c(
            Id = ch.Employee__c,
            Password_Hash__c = hashed.hashHex,
            Password_Salt__c = hashed.saltBase64,
            Hash_Version__c = hashed.hashVersion,
            Password_Reset_Required__c = false,
            Failed_Login_Attempts__c = 0,
            Locked_Until__c = null
        );
        update emp;

        ch.Is_Consumed__c = true;
        ch.Consumed_At__c = now;
        update ch;

        revokeEmployeeSessionsInternal(ch.Employee__c, 'Password reset');
        return new ActionResult(true, 'Password reset successfully. Please sign in with your new password.');
    }

    public static ActionResult changeOwnPassword(
        String sessionToken,
        String currentPassword,
        String newPassword
    ) {
        AuthzService.AuthContext ctx = AuthzService.requireSession(sessionToken);
        try {
            PasswordHasher.validateNewPasswordPolicy(newPassword);
        } catch (PasswordHasher.PasswordPolicyException ex) {
            return new ActionResult(false, ex.getMessage());
        }

        Employee__c emp = [
            SELECT Id, Password_Hash__c, Password_Salt__c, Hash_Version__c
            FROM Employee__c
            WHERE Id = :ctx.employeeId
            LIMIT 1
            FOR UPDATE
        ];

        if (!PasswordHasher.verifyPassword(currentPassword, emp.Password_Hash__c, emp.Password_Salt__c, emp.Hash_Version__c)) {
            return new ActionResult(false, 'Current password is incorrect.');
        }

        PasswordHasher.HashResult hashed = PasswordHasher.hashPassword(newPassword);
        emp.Password_Hash__c = hashed.hashHex;
        emp.Password_Salt__c = hashed.saltBase64;
        emp.Hash_Version__c = hashed.hashVersion;
        emp.Password_Reset_Required__c = false;
        update emp;

        revokeEmployeeSessionsInternal(emp.Id, 'Password change');
        return new ActionResult(true, 'Password changed successfully. Please sign in again.');
    }

    public static String createActivationChallenge(Id employeeId) {
        Datetime now = TimeZoneUtil.now();
        List<Auth_Challenge__c> prior = [
            SELECT Id, Is_Consumed__c, Consumed_At__c
            FROM Auth_Challenge__c
            WHERE
                Employee__c = :employeeId
                AND Challenge_Type__c = 'Account_Activation'
                AND Is_Consumed__c = false
            FOR UPDATE
        ];
        for (Auth_Challenge__c ch : prior) {
            ch.Is_Consumed__c = true;
            ch.Consumed_At__c = now;
        }
        if (!prior.isEmpty()) {
            update prior;
        }

        AppConfigService.SecurityConfig cfg = AppConfigService.getSecurityConfig();
        String rawCode = PasswordHasher.generateActivationCode();
        Auth_Challenge__c chNew = new Auth_Challenge__c(
            Employee__c = employeeId,
            Challenge_Type__c = 'Account_Activation',
            Secret_Digest__c = PasswordHasher.sha256Hex(rawCode),
            Expires_At__c = now.addHours(cfg.activationCodeExpiryHours),
            Attempt_Count__c = 0,
            Is_Consumed__c = false
        );
        insert chNew;
        return rawCode;
    }

    public static void revokeEmployeeSessionsInternal(Id employeeId, String reason) {
        List<Employee_Session__c> activeSessions = [
            SELECT Id, Is_Revoked__c, Active_Employee_Key__c, Revoked_Reason__c
            FROM Employee_Session__c
            WHERE Employee__c = :employeeId AND Is_Revoked__c = false
            FOR UPDATE
        ];
        if (!activeSessions.isEmpty()) {
            for (Employee_Session__c sess : activeSessions) {
                sess.Is_Revoked__c = true;
                sess.Active_Employee_Key__c = null;
                sess.Revoked_Reason__c = reason;
            }
            update activeSessions;
        }
    }
}
