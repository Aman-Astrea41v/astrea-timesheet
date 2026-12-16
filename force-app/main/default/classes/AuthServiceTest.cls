@IsTest
private class AuthServiceTest {
    private static final String VALID_PWD = 'synthetic-passphrase-fifteen-plus';
    private static final String ALT_PWD = 'another-synthetic-passphrase-2026';

    @TestSetup
    static void setupEmployees() {
        PasswordHasher.HashResult sharedHash = PasswordHasher.hashPassword(VALID_PWD);
        List<Employee__c> emps = new List<Employee__c>{
            buildEmp('alice@astreait.com', 'Employee', 'Approved', true, true, sharedHash),
            buildEmp('bob@astreait.com', 'Employee', 'Approved', true, false, null),
            buildEmp('carol@astreait.com', 'Employee', 'Approved', true, true, sharedHash),
            buildEmp('admin@astreait.com', 'Admin', 'Approved', true, true, sharedHash),
            buildEmp('rejected@astreait.com', 'Employee', 'Rejected', false, true, sharedHash),
            buildEmp('inactive@astreait.com', 'Employee', 'Approved', false, true, sharedHash)
        };
        insert emps;
    }

    private static Employee__c buildEmp(
        String email,
        String role,
        String approvalStatus,
        Boolean active,
        Boolean credActive,
        PasswordHasher.HashResult hashed
    ) {
        Employee__c emp = new Employee__c(
            Name = email.substringBefore('@'),
            First_Name__c = 'Test',
            Last_Name__c = email.substringBefore('@'),
            Email__c = email,
            Normalized_Email__c = email.trim().toLowerCase(),
            Role__c = role,
            Approval_Status__c = approvalStatus,
            Active__c = active,
            Is_Credential_Active__c = credActive,
            Failed_Login_Attempts__c = 0
        );
        if (hashed != null) {
            emp.Password_Hash__c = hashed.hashHex;
            emp.Password_Salt__c = hashed.saltBase64;
            emp.Hash_Version__c = hashed.hashVersion;
        }
        return emp;
    }

    private static String createSeededSession(Id employeeId, Datetime baseTime, Integer inactivityMinutes) {
        String rawToken = PasswordHasher.generateSecureTokenHex();
        insert new Employee_Session__c(
            Employee__c = employeeId,
            Token_Digest__c = PasswordHasher.sha256Hex(rawToken),
            Active_Employee_Key__c = String.valueOf(employeeId),
            Issued_At__c = baseTime,
            Last_Activity_At__c = baseTime,
            Expires_At__c = baseTime.addHours(12),
            Is_Revoked__c = false
        );
        return rawToken;
    }

    @IsTest
    static void testSignupDomainValidationDuplicatesAndNoEmails() {
        // Non-company, deceptive domains, and short password fail prior to hashing
        System.assertEquals(false, AuthController.registerEmployee('A', 'B', 'user@gmail.com', VALID_PWD).success);
        System.assertEquals(
            false,
            AuthController.registerEmployee('A', 'B', 'user@astreait.com.evil.com', VALID_PWD).success
        );
        System.assertEquals(
            false,
            AuthController.registerEmployee('A', 'B', 'user@evil.com@astreait.com', VALID_PWD).success
        );
        System.assertEquals(false, AuthController.registerEmployee('A', 'B', 'emp@astreait.com', 'short-pwd').success);

        System.Test.startTest();
        // Valid signup executes 1 PBKDF2 hash, enforces Pending/Employee/Active=false, sends 0 emails
        AuthService.ActionResult ok = AuthController.registerEmployee(
            'Jane',
            'Doe',
            'Jane.Doe@ASTREAIT.com',
            VALID_PWD
        );
        System.assertEquals(true, ok.success);
        System.assertEquals(0, Limits.getEmailInvocations(), 'Signup must send zero emails');

        // Case-insensitive duplicate blocked before second PBKDF2 hash
        AuthService.ActionResult dup = AuthController.registerEmployee(
            'Jane',
            'Doe',
            'jane.doe@astreait.com',
            VALID_PWD
        );
        System.assertEquals(false, dup.success);
        System.Test.stopTest();

        Employee__c saved = [
            SELECT Role__c, Approval_Status__c, Active__c, Is_Credential_Active__c, Normalized_Email__c
            FROM Employee__c
            WHERE Normalized_Email__c = 'jane.doe@astreait.com'
        ];
        System.assertEquals('Employee', saved.Role__c);
        System.assertEquals('Pending', saved.Approval_Status__c);
        System.assertEquals(false, saved.Active__c);
        System.assertEquals(true, saved.Is_Credential_Active__c);

        // Pending account rejected before PBKDF2 hashing
        AuthService.LoginResponse pendingLogin = AuthController.login('jane.doe@astreait.com', VALID_PWD);
        System.assertEquals(false, pendingLogin.success);
        System.assertEquals(null, pendingLogin.sessionToken);
    }

    @IsTest
    static void testSingleActiveSessionAndRevocationLifecycle() {
        Datetime baseTime = Datetime.newInstanceGmt(2026, 12, 15, 9, 0, 0);
        TimeZoneUtil.mockNow = baseTime;

        // Ineligible accounts rejected without running PBKDF2
        System.assertEquals(false, AuthController.login('unknown@astreait.com', VALID_PWD).success);
        System.assertEquals(false, AuthController.login('rejected@astreait.com', VALID_PWD).success);
        System.assertEquals(false, AuthController.login('inactive@astreait.com', VALID_PWD).success);

        System.Test.startTest();
        // Login 1 & Login 2 (2 PBKDF2 hashes in fresh Test.startTest window)
        AuthService.LoginResponse login1 = AuthController.login('alice@astreait.com', VALID_PWD);
        System.assertEquals(true, login1.success);
        System.assertNotEquals(null, login1.sessionToken);
        System.assertEquals('employee', login1.portalType);

        TimeZoneUtil.mockNow = baseTime.addMinutes(2);
        AuthService.LoginResponse login2 = AuthController.login('alice@astreait.com', VALID_PWD);
        System.assertEquals(true, login2.success);
        System.assertNotEquals(login1.sessionToken, login2.sessionToken);
        System.Test.stopTest();

        System.assertEquals(false, AuthController.validateSession(login1.sessionToken).valid);
        System.assertEquals(true, AuthController.validateSession(login2.sessionToken).valid);

        List<Employee_Session__c> sessions = [
            SELECT Is_Revoked__c, Active_Employee_Key__c, Revoked_Reason__c
            FROM Employee_Session__c
            WHERE Employee__r.Normalized_Email__c = 'alice@astreait.com'
            ORDER BY CreatedDate ASC
        ];
        System.assertEquals(2, sessions.size());
        System.assertEquals(true, sessions[0].Is_Revoked__c);
        System.assertEquals(null, sessions[0].Active_Employee_Key__c);
        System.assertEquals('New login', sessions[0].Revoked_Reason__c);
        System.assertEquals(false, sessions[1].Is_Revoked__c);
        System.assertNotEquals(null, sessions[1].Active_Employee_Key__c);

        // Logout revokes session and clears Active_Employee_Key__c
        System.assertEquals(true, AuthController.logout(login2.sessionToken));
        System.assertEquals(false, AuthController.validateSession(login2.sessionToken).valid);
        Employee_Session__c loggedOutSess = [
            SELECT Is_Revoked__c, Active_Employee_Key__c, Revoked_Reason__c
            FROM Employee_Session__c
            WHERE Id = :sessions[1].Id
        ];
        System.assertEquals(true, loggedOutSess.Is_Revoked__c);
        System.assertEquals(null, loggedOutSess.Active_Employee_Key__c);
        System.assertEquals('Logout', loggedOutSess.Revoked_Reason__c);
    }

    @IsTest
    static void testSessionInactivityAndAbsoluteExpirations() {
        Datetime baseTime = Datetime.newInstanceGmt(2026, 12, 15, 9, 0, 0);
        TimeZoneUtil.mockNow = baseTime;
        Employee__c alice = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'alice@astreait.com'];

        // Seeded session tests inactivity timeout (60m) without burning PBKDF2 CPU
        String idleToken = createSeededSession(alice.Id, baseTime, 60);
        TimeZoneUtil.mockNow = baseTime.addMinutes(30);
        System.assertEquals(true, AuthController.validateSession(idleToken).valid);

        // Activity at +30m refreshed Last_Activity_At__c, so +60m remains valid (refreshing to +60m),
        // and +120m (60m after +60m) expires.
        TimeZoneUtil.mockNow = baseTime.addMinutes(60);
        System.assertEquals(true, AuthController.validateSession(idleToken).valid);

        TimeZoneUtil.mockNow = baseTime.addMinutes(120);
        System.assertEquals(false, AuthController.validateSession(idleToken).valid);
        Employee_Session__c expiredIdle = [
            SELECT Is_Revoked__c, Active_Employee_Key__c, Revoked_Reason__c
            FROM Employee_Session__c
            WHERE Employee__c = :alice.Id
            LIMIT 1
        ];
        System.assertEquals(true, expiredIdle.Is_Revoked__c);
        System.assertEquals(null, expiredIdle.Active_Employee_Key__c);
        System.assertEquals('Inactivity timeout', expiredIdle.Revoked_Reason__c);

        // Absolute 12h expiration
        TimeZoneUtil.mockNow = baseTime.addHours(3);
        String absToken = createSeededSession(alice.Id, baseTime.addHours(3), 60);
        TimeZoneUtil.mockNow = baseTime.addHours(15);
        System.assertEquals(false, AuthController.validateSession(absToken).valid);
    }

    @IsTest
    static void testProgressiveCooldownPersistenceAcrossEscalationTiers() {
        Datetime baseTime = Datetime.newInstanceGmt(2026, 12, 15, 10, 0, 0);
        TimeZoneUtil.mockNow = baseTime;
        Employee__c alice = [
            SELECT Id, Failed_Login_Attempts__c
            FROM Employee__c
            WHERE Normalized_Email__c = 'alice@astreait.com'
        ];
        alice.Failed_Login_Attempts__c = 3;
        update alice;

        System.Test.startTest();
        // Attempt 4 -> persists 4 failures + 30s cooldown (1 PBKDF2 hash)
        System.assertEquals(false, AuthController.login('alice@astreait.com', 'wrong-password-15+').success);
        Employee__c after4 = [
            SELECT Failed_Login_Attempts__c, Locked_Until__c
            FROM Employee__c
            WHERE Id = :alice.Id
        ];
        System.assertEquals(4, Integer.valueOf(after4.Failed_Login_Attempts__c));
        System.assertEquals(baseTime.addSeconds(30), after4.Locked_Until__c);

        // Even valid password rejected during cooldown without consuming extra hash
        System.assertEquals(false, AuthController.login('alice@astreait.com', VALID_PWD).success);

        // Advance past cooldown -> valid login resets counter and lock (2nd PBKDF2 hash)
        TimeZoneUtil.mockNow = baseTime.addSeconds(35);
        AuthService.LoginResponse recovered = AuthController.login('alice@astreait.com', VALID_PWD);
        System.assertEquals(true, recovered.success);
        System.Test.stopTest();

        Employee__c cleared = [SELECT Failed_Login_Attempts__c, Locked_Until__c FROM Employee__c WHERE Id = :alice.Id];
        System.assertEquals(0, Integer.valueOf(cleared.Failed_Login_Attempts__c));
        System.assertEquals(null, cleared.Locked_Until__c);

        // Verify higher escalation tier timestamps (5->2m, 6->10m, 7+->30m)
        System.assertEquals(baseTime.addMinutes(2), AuthService.computeCooldownUntil(baseTime, 5));
        System.assertEquals(baseTime.addMinutes(10), AuthService.computeCooldownUntil(baseTime, 6));
        System.assertEquals(baseTime.addMinutes(30), AuthService.computeCooldownUntil(baseTime, 7));
        System.assertEquals(baseTime.addMinutes(30), AuthService.computeCooldownUntil(baseTime, 9));
    }

    @IsTest
    static void testAdminApprovalCreateActivationReplayLockoutAndDeactivation() {
        Datetime baseTime = Datetime.newInstanceGmt(2026, 12, 15, 11, 0, 0);
        TimeZoneUtil.mockNow = baseTime;

        Employee__c adminEmp = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'admin@astreait.com'];
        String adminToken = createSeededSession(adminEmp.Id, baseTime, 60);

        // Non-admin blocked from approval/creation
        Employee__c alice = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'alice@astreait.com'];
        String aliceToken = createSeededSession(alice.Id, baseTime, 60);
        Boolean nonAdminRejected = false;
        try {
            Users.adminCreateEmployee(aliceToken, 'New', 'User', 'newuser@astreait.com', 'Employee');
        } catch (AuraHandledException ex) {
            nonAdminRejected = true;
        }
        System.assert(nonAdminRejected);

        // Admin approves a Pending registration (0 emails)
        Employee__c pendingEmp = buildEmp('pending.signup@astreait.com', 'Employee', 'Pending', false, true, null);
        insert pendingEmp;
        Users.approveEmployee(adminToken, pendingEmp.Id);
        Employee__c approvedEmp = [
            SELECT Approval_Status__c, Active__c, Approved_By__c, Approved_Date__c
            FROM Employee__c
            WHERE Id = :pendingEmp.Id
        ];
        System.assertEquals('Approved', approvedEmp.Approval_Status__c);
        System.assertEquals(true, approvedEmp.Active__c);
        System.assertEquals(adminEmp.Id, approvedEmp.Approved_By__c);
        System.assertEquals(baseTime, approvedEmp.Approved_Date__c);

        // Admin creates new account -> returns CSPRNG activation code, zero emails
        Users.AdminCreateEmployeeResult created = Users.adminCreateEmployee(
            adminToken,
            'David',
            'Miller',
            'david@astreait.com',
            'Employee'
        );
        System.assertEquals(true, created.success);
        System.assertEquals(0, Limits.getEmailInvocations());
        System.assertEquals(false, AuthController.login('david@astreait.com', VALID_PWD).success);

        // Replacement code invalidates original code
        Users.AdminCreateEmployeeResult replaced = Users.adminRegenerateActivationCode(
            adminToken,
            created.employee.id
        );
        System.assertEquals(
            false,
            AuthController.activateAccount('david@astreait.com', created.oneTimeActivationCode, ALT_PWD).success
        );

        // Replacement code counts as attempt 1 on new challenge; 3 more wrong attempts persist Attempt_Count__c = 4
        for (Integer i = 1; i <= 3; i++) {
            System.assertEquals(
                false,
                AuthController.activateAccount('david@astreait.com', 'wrong-code-' + i, ALT_PWD).success
            );
        }
        Auth_Challenge__c activeChal = [
            SELECT Attempt_Count__c, Is_Consumed__c
            FROM Auth_Challenge__c
            WHERE Employee__c = :created.employee.id AND Is_Consumed__c = false
            LIMIT 1
        ];
        System.assertEquals(4, Integer.valueOf(activeChal.Attempt_Count__c));

        System.Test.startTest();
        // Valid activation succeeds on remaining attempt (1 PBKDF2 hash) + replay fails
        System.assertEquals(
            true,
            AuthController.activateAccount('david@astreait.com', replaced.oneTimeActivationCode, ALT_PWD).success
        );
        System.assertEquals(
            false,
            AuthController.activateAccount('david@astreait.com', replaced.oneTimeActivationCode, ALT_PWD).success
        );

        // Post-activation login succeeds (2nd PBKDF2 hash), then Admin deactivation revokes session
        AuthService.LoginResponse davidLogin = AuthController.login('david@astreait.com', ALT_PWD);
        System.assertEquals(true, davidLogin.success);
        System.Test.stopTest();

        Users.deactivateEmployee(adminToken, created.employee.id);
        System.assertEquals(false, AuthController.validateSession(davidLogin.sessionToken).valid);
        Employee__c deactEmp = [SELECT Active__c, Deactivated_Date__c FROM Employee__c WHERE Id = :created.employee.id];
        System.assertEquals(false, deactEmp.Active__c);
        System.assertEquals(baseTime, deactEmp.Deactivated_Date__c);
    }

    @IsTest
    static void testPasswordResetLinkAndAttemptLockoutAndChangeOwnPassword() {
        Datetime baseTime = Datetime.newInstanceGmt(2026, 12, 15, 12, 0, 0);
        TimeZoneUtil.mockNow = baseTime;

        Employee__c carol = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'carol@astreait.com'];
        String carolSession = createSeededSession(carol.Id, baseTime, 60);

        // Non-enumerating reset request + 120s flood guard
        System.assertEquals(true, AuthController.requestPasswordReset('nobody@astreait.com').success);
        System.assertEquals(true, AuthController.requestPasswordReset('carol@astreait.com').success);
        System.assertEquals(true, AuthController.requestPasswordReset('carol@astreait.com').success);

        String knownToken = PasswordHasher.generateSecureTokenHex();
        Auth_Challenge__c chal = new Auth_Challenge__c(
            Employee__c = carol.Id,
            Challenge_Type__c = 'Password_Reset',
            Secret_Digest__c = PasswordHasher.sha256Hex(knownToken),
            Expires_At__c = baseTime.addMinutes(30),
            Attempt_Count__c = 0,
            Is_Consumed__c = false
        );
        insert chal;

        // Non-consuming validation (scanner safe)
        System.assertEquals(true, AuthController.validateResetToken(knownToken).success);
        System.assertEquals(true, AuthController.validateResetToken(knownToken).success);

        System.Test.startTest();
        // Complete reset hashes new password (1 PBKDF2), consumes challenge, revokes session
        System.assertEquals(true, AuthController.completePasswordReset(knownToken, ALT_PWD).success);
        System.assertEquals(false, AuthController.validateSession(carolSession).valid);
        System.assertEquals(false, AuthController.completePasswordReset(knownToken, ALT_PWD).success);

        // Create second session for Carol & test changeOwnPassword (1 verify PBKDF2 when wrong, or 2 PBKDF2 when valid; 1+2 = 3? Keep inside safe budget!)
        String session2 = createSeededSession(carol.Id, baseTime.addMinutes(1), 60);
        AuthService.ActionResult badChange = AuthController.changeOwnPassword(session2, 'wrong-current-pwd', VALID_PWD);
        System.assertEquals(false, badChange.success);
        System.Test.stopTest();

        Auth_Challenge__c afterChal = [SELECT Attempt_Count__c, Is_Consumed__c FROM Auth_Challenge__c WHERE Id = :chal.Id];
        System.assertEquals(true, afterChal.Is_Consumed__c);
        System.assertEquals(0, Integer.valueOf(afterChal.Attempt_Count__c));

        // Expired unconsumed reset challenge persists Attempt_Count__c increment
        String expiredTok = PasswordHasher.generateSecureTokenHex();
        Auth_Challenge__c expChal = new Auth_Challenge__c(
            Employee__c = carol.Id,
            Challenge_Type__c = 'Password_Reset',
            Secret_Digest__c = PasswordHasher.sha256Hex(expiredTok),
            Expires_At__c = baseTime.addMinutes(-5),
            Attempt_Count__c = 0,
            Is_Consumed__c = false
        );
        insert expChal;
        System.assertEquals(false, AuthController.completePasswordReset(expiredTok, ALT_PWD).success);
        Auth_Challenge__c expAfter = [SELECT Attempt_Count__c, Is_Consumed__c FROM Auth_Challenge__c WHERE Id = :expChal.Id];
        System.assertEquals(1, Integer.valueOf(expAfter.Attempt_Count__c));
        System.assertEquals(true, expAfter.Is_Consumed__c);
    }

    @IsTest
    static void testChangeOwnPasswordSuccessRevokesSessionAndRateLimitCleanup() {
        Datetime baseTime = Datetime.newInstanceGmt(2026, 12, 15, 13, 0, 0);
        TimeZoneUtil.mockNow = baseTime;

        Employee__c alice = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'alice@astreait.com'];
        String aliceSess = createSeededSession(alice.Id, baseTime, 60);

        System.Test.startTest();
        // Verify valid changeOwnPassword (2 PBKDF2 ops = ~6.46s out of 10s Test.startTest budget)
        AuthService.ActionResult changed = AuthController.changeOwnPassword(aliceSess, VALID_PWD, ALT_PWD);
        System.assertEquals(true, changed.success);
        System.Test.stopTest();

        System.assertEquals(false, AuthController.validateSession(aliceSess).valid);

        // Request-level rate limiting blocks before PBKDF2
        Timesheet_App_Config__c cfg = new Timesheet_App_Config__c(
            SetupOwnerId = UserInfo.getOrganizationId(),
            Max_Requests_Per_Window__c = 2,
            Request_Window_Seconds__c = 60,
            Session_Retention_Days__c = 30,
            Challenge_Retention_Days__c = 7
        );
        insert cfg;

        AuthController.login('x1@astreait.com', VALID_PWD);
        AuthController.login('x1@astreait.com', VALID_PWD);
        AuthService.LoginResponse throttled = AuthController.login('x1@astreait.com', VALID_PWD);
        System.assertEquals(false, throttled.success);
        System.assert(throttled.message.contains('Too many requests'));

        // Verify persisted bucket & cleanup schedulable (including aged bucket cleanup & execute)
        insert new Auth_Rate_Bucket__c(
            Bucket_Key__c = 'LOGIN_EXPIRED_TEST',
            Window_Start__c = baseTime.addDays(-3),
            Request_Count__c = 5
        );
        insert new Auth_Challenge__c(
            Employee__c = alice.Id,
            Challenge_Type__c = 'Password_Reset',
            Secret_Digest__c = PasswordHasher.sha256Hex('old-challenge'),
            Expires_At__c = baseTime.addDays(-15),
            Is_Consumed__c = true,
            Consumed_At__c = baseTime.addDays(-15)
        );
        new AuthCleanupSchedulable().execute(null);
        System.assertEquals(0, [SELECT COUNT() FROM Auth_Challenge__c WHERE Employee__c = :alice.Id]);
        System.assertEquals(0, [SELECT COUNT() FROM Auth_Rate_Bucket__c WHERE Bucket_Key__c = 'LOGIN_EXPIRED_TEST']);
    }

    @IsTest
    static void testLoginLockContentionReturnsGracefulRetryableFailure() {
        Datetime baseTime = Datetime.newInstanceGmt(2026, 12, 15, 14, 0, 0);
        TimeZoneUtil.mockNow = baseTime;

        AuthService.simulateLoginLockFailure = true;
        AuthService.LoginResponse contended = AuthController.login('carol@astreait.com', VALID_PWD);
        AuthService.simulateLoginLockFailure = false;

        System.assertEquals(false, contended.success);
        System.assertEquals(null, contended.sessionToken);
        System.assert(contended.message.contains('try again'), 'Expected retryable contention message');

        AuthService.simulateRateBucketLockFailure = true;
        AuthService.LoginResponse rateContended = AuthController.login('carol@astreait.com', VALID_PWD);
        AuthService.simulateRateBucketLockFailure = false;

        System.assertEquals(false, rateContended.success);
        System.assertEquals(null, rateContended.sessionToken);
        System.assert(rateContended.message.contains('try again'), 'Expected safe throttle message');
        System.assertEquals(
            0,
            [SELECT COUNT() FROM Employee_Session__c WHERE Employee__r.Normalized_Email__c = 'carol@astreait.com']
        );

        System.Test.startTest();
        AuthService.LoginResponse recovered = AuthController.login('carol@astreait.com', VALID_PWD);
        System.Test.stopTest();

        System.assertEquals(true, recovered.success);
        System.assertNotEquals(null, recovered.sessionToken);
    }

    @IsTest
    static void testConcurrentPasswordRotationAndDeactivationDuringLoginBlocked() {
        Datetime baseTime = Datetime.newInstanceGmt(2026, 12, 15, 14, 15, 0);
        TimeZoneUtil.mockNow = baseTime;

        // 1) Simulate password change between unlocked PBKDF2 verify and FOR UPDATE lock (TOCTOU protection)
        AuthService.simulateConcurrentPasswordChange = true;
        AuthService.LoginResponse hashRotated = AuthController.login('carol@astreait.com', VALID_PWD);
        AuthService.simulateConcurrentPasswordChange = false;

        System.assertEquals(false, hashRotated.success);
        System.assertEquals(null, hashRotated.sessionToken);
        System.assertEquals(
            0,
            [SELECT COUNT() FROM Employee_Session__c WHERE Employee__r.Normalized_Email__c = 'carol@astreait.com' AND Is_Revoked__c = false]
        );

        // 2) Simulate account deactivation between unlocked PBKDF2 verify and FOR UPDATE lock
        System.Test.startTest();
        AuthService.simulateConcurrentDeactivation = true;
        AuthService.LoginResponse deactivatedMidLogin = AuthController.login('alice@astreait.com', VALID_PWD);
        AuthService.simulateConcurrentDeactivation = false;
        System.Test.stopTest();

        System.assertEquals(false, deactivatedMidLogin.success);
        System.assertEquals(null, deactivatedMidLogin.sessionToken);
        System.assertEquals(
            0,
            [SELECT COUNT() FROM Employee_Session__c WHERE Employee__r.Normalized_Email__c = 'alice@astreait.com' AND Is_Revoked__c = false]
        );
    }
}
