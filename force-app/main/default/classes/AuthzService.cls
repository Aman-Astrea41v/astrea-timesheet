public without sharing class AuthzService {
    // Throttle sliding-window Last_Activity_At__c DML to reduce lock contention;
    // inactivity expiry remains accurate within <= 60 seconds.
    @TestVisible
    private static final Long ACTIVITY_THROTTLE_MS = 60000L;

    public class AuthContext {
        public Id employeeId;
        public String email;
        public String fullName;
        public String firstName;
        public String lastName;
        public String role;
        public Boolean isAdmin;
        public Boolean isTeamLead;
        public Id sessionId;
    }

    public static AuthContext requireSession(String sessionToken) {
        return validateSessionInternal(sessionToken, true, true);
    }

    public static AuthContext validateSessionReadOnly(String sessionToken) {
        return validateSessionInternal(sessionToken, false, true);
    }

    private static AuthContext validateSessionInternal(
        String sessionToken,
        Boolean throwOnInvalid,
        Boolean allowDml
    ) {
        if (String.isBlank(sessionToken)) {
            if (throwOnInvalid) {
                throw new AuraHandledException('UNAUTHORIZED_SESSION: Missing authentication session.');
            }
            return null;
        }

        String tokenDigest = PasswordHasher.sha256Hex(sessionToken.trim());
        List<Employee_Session__c> sessions = [
            SELECT
                Id,
                Employee__c,
                Issued_At__c,
                Last_Activity_At__c,
                Expires_At__c,
                Is_Revoked__c,
                Active_Employee_Key__c,
                Employee__r.Id,
                Employee__r.Name,
                Employee__r.First_Name__c,
                Employee__r.Last_Name__c,
                Employee__r.Email__c,
                Employee__r.Role__c,
                Employee__r.Approval_Status__c,
                Employee__r.Active__c,
                Employee__r.Is_Credential_Active__c
            FROM Employee_Session__c
            WHERE Token_Digest__c = :tokenDigest
            LIMIT 1
        ];

        if (sessions.isEmpty()) {
            if (throwOnInvalid) {
                throw new AuraHandledException('UNAUTHORIZED_SESSION: Invalid session.');
            }
            return null;
        }

        Employee_Session__c sess = sessions[0];
        Employee__c emp = sess.Employee__r;
        Datetime now = TimeZoneUtil.now();
        AppConfigService.SecurityConfig cfg = AppConfigService.getSecurityConfig();

        Boolean isEligibleEmployee =
            emp != null &&
            emp.Active__c == true &&
            emp.Approval_Status__c == 'Approved' &&
            emp.Is_Credential_Active__c == true;

        Boolean isAbsoluteExpired = sess.Expires_At__c == null || now >= sess.Expires_At__c;
        Boolean isIdleExpired =
            sess.Last_Activity_At__c == null ||
            now >= sess.Last_Activity_At__c.addMinutes(cfg.inactivityMinutes);

        if (sess.Is_Revoked__c == true || !isEligibleEmployee || isAbsoluteExpired || isIdleExpired) {
            if (allowDml && sess.Is_Revoked__c != true) {
                sess.Is_Revoked__c = true;
                sess.Active_Employee_Key__c = null;
                sess.Revoked_Reason__c = !isEligibleEmployee
                    ? 'Account ineligible'
                    : (isAbsoluteExpired ? 'Absolute timeout' : 'Inactivity timeout');
                update sess;
            }
            if (throwOnInvalid) {
                throw new AuraHandledException('UNAUTHORIZED_SESSION: Session expired or revoked.');
            }
            return null;
        }

        if (allowDml && (now.getTime() - sess.Last_Activity_At__c.getTime()) >= ACTIVITY_THROTTLE_MS) {
            sess.Last_Activity_At__c = now;
            update sess;
        }

        AuthContext ctx = new AuthContext();
        ctx.sessionId = sess.Id;
        ctx.employeeId = emp.Id;
        ctx.email = emp.Email__c;
        ctx.fullName = emp.Name;
        ctx.firstName = emp.First_Name__c;
        ctx.lastName = emp.Last_Name__c;
        ctx.role = String.isNotBlank(emp.Role__c) ? emp.Role__c : 'Employee';
        ctx.isAdmin = (ctx.role == 'Admin');
        ctx.isTeamLead = (ctx.role == 'Team Lead');
        return ctx;
    }

    public static AuthContext requireSessionBeforeCallout(String sessionToken) {
        return validateSessionInternal(sessionToken, true, false);
    }

    public static AuthContext requireAdmin(String sessionToken) {
        AuthContext ctx = requireSession(sessionToken);
        if (!ctx.isAdmin) {
            throw new AuraHandledException('FORBIDDEN_ROLE: Administrative privileges required.');
        }
        return ctx;
    }

    public static AuthContext requireEmployeePortalUser(String sessionToken) {
        AuthContext ctx = requireSession(sessionToken);
        if (ctx.isAdmin) {
            throw new AuraHandledException(
                'FORBIDDEN_ROLE: Admin accounts cannot access personal attendance or timesheet functionality.'
            );
        }
        return ctx;
    }

    public static AuthContext requireEmployeePortalUserBeforeCallout(String sessionToken) {
        AuthContext ctx = validateSessionInternal(sessionToken, true, false);
        if (ctx.isAdmin) {
            throw new AuraHandledException(
                'FORBIDDEN_ROLE: Admin accounts cannot access personal attendance or timesheet functionality.'
            );
        }
        return ctx;
    }
}
