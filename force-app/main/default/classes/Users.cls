public without sharing class Users {
    private static final Set<String> ALLOWED_ROLES = new Set<String>{ 'Employee', 'Team Lead', 'Admin' };

    public class EmployeeProfileDTO {
        @AuraEnabled public Id id;
        @AuraEnabled public Decimal employeeNumber;
        @AuraEnabled public Decimal batch;
        @AuraEnabled public String firstName;
        @AuraEnabled public String lastName;
        @AuraEnabled public String fullName;
        @AuraEnabled public String email;
        @AuraEnabled public String collegeName;
        @AuraEnabled public String phone;
        @AuraEnabled public String street;
        @AuraEnabled public String city;
        @AuraEnabled public String postalCode;
        @AuraEnabled public String stateCode;
        @AuraEnabled public String countryCode;
        @AuraEnabled public String stateName;
        @AuraEnabled public String role;
    }

    public class AdminCreateEmployeeResult {
        @AuraEnabled public Boolean success;
        @AuraEnabled public String message;
        @AuraEnabled public AuthService.EmployeeSummaryDTO employee;
        @AuraEnabled public String oneTimeActivationCode;
    }

    @AuraEnabled
    public static EmployeeProfileDTO getMyProfile(String sessionToken) {
        AuthzService.AuthContext ctx = AuthzService.requireSession(sessionToken);
        Employee__c emp = [
            SELECT
                Id,
                Employee_Id__c,
                CollegeName__c,
                First_Name__c,
                Last_Name__c,
                Name,
                Email__c,
                Address__c,
                Phone__c,
                Batch__c,
                Role__c
            FROM Employee__c
            WHERE Id = :ctx.employeeId
            LIMIT 1
        ];

        EmployeeProfileDTO dto = new EmployeeProfileDTO();
        dto.id = emp.Id;
        dto.employeeNumber = emp.Employee_Id__c;
        dto.batch = emp.Batch__c;
        dto.firstName = emp.First_Name__c;
        dto.lastName = emp.Last_Name__c;
        dto.fullName = emp.Name;
        dto.email = emp.Email__c;
        dto.collegeName = emp.CollegeName__c;
        dto.phone = emp.Phone__c;
        dto.role = String.isNotBlank(emp.Role__c) ? emp.Role__c : 'Employee';
        dto.street = emp.Address__c != null ? emp.Address__c.getStreet() : null;
        dto.city = emp.Address__c != null ? emp.Address__c.getCity() : null;
        dto.postalCode = emp.Address__c != null ? emp.Address__c.getPostalCode() : null;
        dto.stateCode = emp.Address__c != null ? emp.Address__c.getStateCode() : 'UP';
        dto.countryCode = emp.Address__c != null ? emp.Address__c.getCountryCode() : 'IN';
        dto.stateName = emp.Address__c != null ? emp.Address__c.getState() : 'Uttar Pradesh';
        return dto;
    }

    @AuraEnabled
    public static Boolean updateMyProfile(
        String sessionToken,
        Map<String, String> address,
        String collegeName,
        String phone
    ) {
        AuthzService.AuthContext ctx = AuthzService.requireSession(sessionToken);
        Employee__c emp = [
            SELECT Id, CollegeName__c, Address__c, Phone__c
            FROM Employee__c
            WHERE Id = :ctx.employeeId
            LIMIT 1
        ];

        if (address != null) {
            emp.Address__Street__s = address.get('street');
            emp.Address__City__s = address.get('city');
            emp.Address__PostalCode__s = address.get('postalCode');
            String stateVal = address.get('state');
            emp.Address__StateCode__s = stateVal;
            if (String.isNotBlank(stateVal) || String.isNotBlank(address.get('country'))) {
                emp.Address__CountryCode__s = String.isNotBlank(address.get('country'))
                    ? address.get('country')
                    : 'IN';
            }
        }
        if (String.isNotBlank(phone) && !Pattern.matches('^[0-9]{10}$', phone.trim())) {
            throw new AuraHandledException('Phone must be 10 digits.');
        }
        emp.CollegeName__c = String.isBlank(collegeName) || collegeName == 'N/A' ? null : collegeName;
        emp.Phone__c = String.isBlank(phone) ? null : phone.trim();
        update emp;
        return true;
    }

    @AuraEnabled
    public static List<AuthService.EmployeeSummaryDTO> listPendingRegistrations(String sessionToken) {
        AuthzService.requireAdmin(sessionToken);
        List<AuthService.EmployeeSummaryDTO> results = new List<AuthService.EmployeeSummaryDTO>();
        for (Employee__c emp : [
            SELECT
                Id,
                Name,
                First_Name__c,
                Last_Name__c,
                Email__c,
                Role__c,
                Approval_Status__c,
                Active__c,
                Is_Credential_Active__c
            FROM Employee__c
            WHERE Approval_Status__c = 'Pending'
            ORDER BY CreatedDate ASC
            LIMIT 200
        ]) {
            results.add(AuthService.toSummaryDTO(emp));
        }
        return results;
    }

    @AuraEnabled
    public static List<AuthService.EmployeeSummaryDTO> listEmployeesForAdmin(String sessionToken) {
        AuthzService.requireAdmin(sessionToken);
        List<AuthService.EmployeeSummaryDTO> results = new List<AuthService.EmployeeSummaryDTO>();
        for (Employee__c emp : [
            SELECT
                Id,
                Name,
                First_Name__c,
                Last_Name__c,
                Email__c,
                Role__c,
                Approval_Status__c,
                Active__c,
                Is_Credential_Active__c
            FROM Employee__c
            ORDER BY CreatedDate DESC
            LIMIT 500
        ]) {
            results.add(AuthService.toSummaryDTO(emp));
        }
        return results;
    }

    @AuraEnabled
    public static AuthService.EmployeeSummaryDTO approveEmployee(String sessionToken, Id targetEmployeeId) {
        AuthzService.AuthContext adminCtx = AuthzService.requireAdmin(sessionToken);
        if (targetEmployeeId == null) {
            throw new AuraHandledException('Target employee ID is required.');
        }

        List<Employee__c> emps = [
            SELECT
                Id,
                Name,
                First_Name__c,
                Last_Name__c,
                Email__c,
                Role__c,
                Approval_Status__c,
                Active__c,
                Is_Credential_Active__c
            FROM Employee__c
            WHERE Id = :targetEmployeeId
            LIMIT 1
            FOR UPDATE
        ];
        if (emps.isEmpty()) {
            throw new AuraHandledException('Employee record not found.');
        }

        Employee__c emp = emps[0];
        if (emp.Approval_Status__c != 'Pending') {
            throw new AuraHandledException('Only pending registrations can be approved.');
        }

        emp.Approval_Status__c = 'Approved';
        emp.Active__c = true;
        emp.Approved_By__c = adminCtx.employeeId;
        emp.Approved_Date__c = TimeZoneUtil.now();
        update emp;

        return AuthService.toSummaryDTO(emp);
    }

    @AuraEnabled
    public static AuthService.EmployeeSummaryDTO rejectEmployee(String sessionToken, Id targetEmployeeId) {
        AuthzService.AuthContext adminCtx = AuthzService.requireAdmin(sessionToken);
        if (targetEmployeeId == null) {
            throw new AuraHandledException('Target employee ID is required.');
        }
        if (targetEmployeeId == adminCtx.employeeId) {
            throw new AuraHandledException('Administrators cannot reject their own active account.');
        }

        List<Employee__c> emps = [
            SELECT
                Id,
                Name,
                First_Name__c,
                Last_Name__c,
                Email__c,
                Role__c,
                Approval_Status__c,
                Active__c,
                Is_Credential_Active__c
            FROM Employee__c
            WHERE Id = :targetEmployeeId
            LIMIT 1
            FOR UPDATE
        ];
        if (emps.isEmpty()) {
            throw new AuraHandledException('Employee record not found.');
        }

        Employee__c emp = emps[0];
        if (emp.Approval_Status__c != 'Pending') {
            throw new AuraHandledException('Only pending registrations can be rejected.');
        }
        emp.Approval_Status__c = 'Rejected';
        emp.Active__c = false;
        update emp;

        AuthService.revokeEmployeeSessionsInternal(emp.Id, 'Registration rejected');
        return AuthService.toSummaryDTO(emp);
    }

    @AuraEnabled
    public static AuthService.EmployeeSummaryDTO deactivateEmployee(String sessionToken, Id targetEmployeeId) {
        AuthzService.AuthContext adminCtx = AuthzService.requireAdmin(sessionToken);
        if (targetEmployeeId == null) {
            throw new AuraHandledException('Target employee ID is required.');
        }
        if (targetEmployeeId == adminCtx.employeeId) {
            throw new AuraHandledException('Administrators cannot deactivate their own active account.');
        }

        List<Employee__c> emps = [
            SELECT
                Id,
                Name,
                First_Name__c,
                Last_Name__c,
                Email__c,
                Role__c,
                Approval_Status__c,
                Active__c,
                Is_Credential_Active__c
            FROM Employee__c
            WHERE Id = :targetEmployeeId
            LIMIT 1
            FOR UPDATE
        ];
        if (emps.isEmpty()) {
            throw new AuraHandledException('Employee record not found.');
        }

        Employee__c emp = emps[0];
        emp.Active__c = false;
        emp.Deactivated_Date__c = TimeZoneUtil.now();
        update emp;

        AuthService.revokeEmployeeSessionsInternal(emp.Id, 'Account deactivated');
        return AuthService.toSummaryDTO(emp);
    }

    @AuraEnabled
    public static AdminCreateEmployeeResult adminCreateEmployee(
        String sessionToken,
        String firstName,
        String lastName,
        String email,
        String role
    ) {
        AuthzService.AuthContext adminCtx = AuthzService.requireAdmin(sessionToken);
        AdminCreateEmployeeResult result = new AdminCreateEmployeeResult();
        result.success = false;

        String cleanFirst = firstName == null ? '' : firstName.trim();
        String cleanLast = lastName == null ? '' : lastName.trim();
        String normalizedEmail = AuthService.normalizeEmail(email);
        String targetRole = String.isBlank(role) ? 'Employee' : role.trim();

        if (String.isBlank(cleanFirst) || String.isBlank(cleanLast)) {
            result.message = 'First name and last name are required.';
            return result;
        }
        if (cleanFirst.length() > 20 || cleanLast.length() > 20) {
            result.message = 'First name and last name must be 20 characters or fewer.';
            return result;
        }
        if (!AuthService.isValidCompanyEmail(normalizedEmail)) {
            result.message = 'A valid @astreait.com email address is required.';
            return result;
        }
        if (!ALLOWED_ROLES.contains(targetRole)) {
            result.message = 'Invalid role specified.';
            return result;
        }

        List<Employee__c> existing = [
            SELECT Id
            FROM Employee__c
            WHERE Normalized_Email__c = :normalizedEmail OR Email__c = :normalizedEmail
            LIMIT 1
        ];
        if (!existing.isEmpty()) {
            result.message = 'An employee with this email already exists.';
            return result;
        }

        Employee__c emp = new Employee__c(
            Name = (cleanFirst + ' ' + cleanLast).trim(),
            First_Name__c = cleanFirst,
            Last_Name__c = cleanLast,
            Email__c = normalizedEmail,
            Normalized_Email__c = normalizedEmail,
            Role__c = targetRole,
            Approval_Status__c = 'Approved',
            Active__c = true,
            Is_Credential_Active__c = false,
            Approved_By__c = adminCtx.employeeId,
            Approved_Date__c = TimeZoneUtil.now(),
            Failed_Login_Attempts__c = 0
        );

        try {
            insert emp;
        } catch (DmlException ex) {
            result.message = 'Unable to create employee account.';
            return result;
        }

        String rawActivationCode = AuthService.createActivationChallenge(emp.Id);

        // Zero emails sent on Admin-created accounts; raw activation code returned once to Admin
        result.success = true;
        result.message = 'Employee account created. Share the one-time activation code privately.';
        result.employee = AuthService.toSummaryDTO(emp);
        result.oneTimeActivationCode = rawActivationCode;
        return result;
    }

    @AuraEnabled
    public static AdminCreateEmployeeResult adminRegenerateActivationCode(
        String sessionToken,
        Id targetEmployeeId
    ) {
        AuthzService.requireAdmin(sessionToken);
        AdminCreateEmployeeResult result = new AdminCreateEmployeeResult();
        result.success = false;

        if (targetEmployeeId == null) {
            result.message = 'Target employee ID is required.';
            return result;
        }

        List<Employee__c> emps = [
            SELECT
                Id,
                Name,
                First_Name__c,
                Last_Name__c,
                Email__c,
                Role__c,
                Approval_Status__c,
                Active__c,
                Is_Credential_Active__c
            FROM Employee__c
            WHERE Id = :targetEmployeeId
            LIMIT 1
            FOR UPDATE
        ];
        if (emps.isEmpty()) {
            result.message = 'Employee record not found.';
            return result;
        }

        Employee__c emp = emps[0];
        if (emp.Approval_Status__c != 'Approved' || emp.Active__c != true) {
            result.message = 'Only approved and active accounts can receive an activation code.';
            return result;
        }
        if (emp.Is_Credential_Active__c == true) {
            result.message = 'Employee credentials are already activated. Use password reset instead.';
            return result;
        }

        String rawActivationCode = AuthService.createActivationChallenge(emp.Id);
        result.success = true;
        result.message = 'Replacement activation code generated. Previous activation codes are invalidated.';
        result.employee = AuthService.toSummaryDTO(emp);
        result.oneTimeActivationCode = rawActivationCode;
        return result;
    }
}
