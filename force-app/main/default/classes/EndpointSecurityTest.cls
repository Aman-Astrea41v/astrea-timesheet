@IsTest
private class EndpointSecurityTest {
    private static final String VALID_PWD = 'synthetic-endpoint-passphrase-15';

    private class MockHttpSuccess implements HttpCalloutMock {
        public HttpResponse respond(HttpRequest req) {
            HttpResponse res = new HttpResponse();
            res.setStatusCode(200);
            if (
                req.getEndpoint().contains('googleapis.com') ||
                req.getEndpoint().contains('Timesheet_Drive_Integration')
            ) {
                if (req.getMethod() == 'GET') {
                    res.setBody('{"files":[{"id":"folder-123"}]}');
                } else {
                    res.setBody('{"id":"file-123"}');
                }
            } else if (req.getEndpoint().contains('countries/states')) {
                res.setBody('{"error":false,"data":{"states":[{"name":"Uttar Pradesh","state_code":"UP"}]}}');
            } else {
                res.setBody('{"data":["Noida"]}');
            }
            return res;
        }
    }

    private class MockHttpFailure implements HttpCalloutMock {
        public HttpResponse respond(HttpRequest req) {
            HttpResponse res = new HttpResponse();
            res.setStatusCode(500);
            res.setBody('{"error":"Drive failure"}');
            return res;
        }
    }

    private static void seedPhotoProofForSession(String sessionToken, String actionUpper, String dateStr) {
        String digest = PasswordHasher.sha256Hex(sessionToken.trim());
        Employee_Session__c sess = [
            SELECT Id
            FROM Employee_Session__c
            WHERE Token_Digest__c = :digest
            LIMIT 1
        ];
        String key = DriveIntegration.buildPhotoProofKey(sess.Id, actionUpper, dateStr);
        upsert new Auth_Rate_Bucket__c(
            Bucket_Key__c = key,
            Window_Start__c = TimeZoneUtil.now().addMinutes(10),
            Request_Count__c = 0
        ) Bucket_Key__c;
    }

    @TestSetup
    static void setupUsers() {
        PasswordHasher.HashResult h = PasswordHasher.hashPassword(VALID_PWD);
        List<Employee__c> emps = new List<Employee__c>{
            buildEmp('emp1@astreait.com', 'Employee', h),
            buildEmp('emp2@astreait.com', 'Employee', h),
            buildEmp('lead1@astreait.com', 'Team Lead', h),
            buildEmp('sysadmin@astreait.com', 'Admin', h)
        };
        insert emps;
    }

    private static Employee__c buildEmp(String email, String role, PasswordHasher.HashResult h) {
        return new Employee__c(
            Name = email.substringBefore('@'),
            First_Name__c = 'Test',
            Last_Name__c = role,
            Email__c = email,
            Normalized_Email__c = email,
            Role__c = role,
            Approval_Status__c = 'Approved',
            Active__c = true,
            Is_Credential_Active__c = true,
            Password_Hash__c = h.hashHex,
            Password_Salt__c = h.saltBase64,
            Hash_Version__c = h.hashVersion
        );
    }

    private static String seedSession(Id empId) {
        Datetime now = TimeZoneUtil.now();
        String token = PasswordHasher.generateSecureTokenHex();
        insert new Employee_Session__c(
            Employee__c = empId,
            Token_Digest__c = PasswordHasher.sha256Hex(token),
            Active_Employee_Key__c = String.valueOf(empId),
            Issued_At__c = now,
            Last_Activity_At__c = now,
            Expires_At__c = now.addHours(12),
            Is_Revoked__c = false
        );
        return token;
    }

    @IsTest
    static void testUnauthenticatedAndCrossUserAccessBlocked() {
        Employee__c emp1 = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'emp1@astreait.com'];
        Employee__c emp2 = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'emp2@astreait.com'];
        Employee__c lead1 = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'lead1@astreait.com'];

        String todayStr = String.valueOf(TimeZoneUtil.todayIST());

        // Unauthenticated invocations must throw AuraHandledException
        Boolean unauthProfile = false;
        try {
            Users.getMyProfile('invalid-token');
        } catch (AuraHandledException ex) {
            unauthProfile = true;
        }
        System.assert(unauthProfile);

        Boolean unauthTasks = false;
        try {
            Tasks.getAllTasks(null, todayStr);
        } catch (AuraHandledException ex) {
            unauthTasks = true;
        }
        System.assert(unauthTasks);

        String t1 = seedSession(emp1.Id);
        String t2 = seedSession(emp2.Id);
        String tLead = seedSession(lead1.Id);

        // Employee and Team Lead cannot call Admin endpoints
        Boolean nonAdminBlocked = false;
        try {
            Users.listPendingRegistrations(t1);
        } catch (AuraHandledException ex) {
            nonAdminBlocked = true;
        }
        System.assert(nonAdminBlocked);

        Boolean leadAdminBlocked = false;
        try {
            Users.listEmployeesForAdmin(tLead);
        } catch (AuraHandledException ex) {
            leadAdminBlocked = true;
        }
        System.assert(leadAdminBlocked);

        // Team Lead CAN access personal portal endpoints
        System.assertEquals(0, Tasks.getAllTasks(tLead, todayStr).size());

        // Punch in first (requiring server-side photo proof) so updateDailyTotal recalculates Daily_Total_Time__c
        seedPhotoProofForSession(t1, 'PUNCHIN', todayStr);
        System.assertEquals(true, Reports.punchInUserApex(t1, '09:00:00', todayStr, 'Office'));
        Tasks.createTask(t1, todayStr, 'Work 1', 'Desc', 60, '10:00', '11:00', 'Apex', '');
        TimeSheet__c emp1Task = [SELECT Id FROM TimeSheet__c WHERE Employee__c = :emp1.Id LIMIT 1];
        System.assertEquals(true, Tasks.updateTask(t1, emp1Task.Id, 'Work 1 Updated', 'Desc 2', 90, '10:00', '11:30', 'Apex', ''));
        System.assertEquals(90, Reports.getDailyTotal(t1, todayStr));

        Boolean crossUpdateBlocked = false;
        try {
            Tasks.updateTask(t2, emp1Task.Id, 'Hijack', 'Desc', 60, '10:00', '11:00', 'Apex', '');
        } catch (AuraHandledException ex) {
            crossUpdateBlocked = true;
        }
        System.assert(crossUpdateBlocked);

        Boolean crossDeleteBlocked = false;
        try {
            Tasks.deleteTask(t2, emp1Task.Id);
        } catch (AuraHandledException ex) {
            crossDeleteBlocked = true;
        }
        System.assert(crossDeleteBlocked);

        Boolean selfDeleteBlocked = false;
        try {
            Tasks.deleteTask(t1, emp1Task.Id);
        } catch (AuraHandledException ex) {
            selfDeleteBlocked = true;
        }
        System.assert(selfDeleteBlocked, 'Employees must not delete their own timesheet entries');
        System.assertEquals(1, [SELECT COUNT() FROM TimeSheet__c WHERE Id = :emp1Task.Id]);

        // Reject backdated task creation and bad durations
        Boolean backdateBlocked = false;
        try {
            String yesterdayStr = String.valueOf(TimeZoneUtil.todayIST().addDays(-1));
            Tasks.createTask(t1, yesterdayStr, 'Backdated', 'Desc', 60, '10:00', '11:00', 'Apex', '');
        } catch (AuraHandledException ex) {
            backdateBlocked = true;
        }
        System.assert(backdateBlocked);

        // Safe updateMyProfile populates countryCode cleanly & only modifies caller's own record
        Users.updateMyProfile(
            t1,
            new Map<String, String>{
                'street' => 'Sector 62',
                'city' => 'Noida',
                'state' => 'UP',
                'postalCode' => '201301'
            },
            'AIT',
            '9999999999'
        );
        System.assertEquals('9999999999', [SELECT Phone__c FROM Employee__c WHERE Id = :emp1.Id].Phone__c);
        System.assertEquals(null, [SELECT Phone__c FROM Employee__c WHERE Id = :emp2.Id].Phone__c);
    }

    @IsTest
    static void testAdminIsolationConfigAndRejectSelfGuard() {
        Employee__c adminEmp = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'sysadmin@astreait.com'];
        String adminToken = seedSession(adminEmp.Id);
        String todayStr = String.valueOf(TimeZoneUtil.todayIST());

        Boolean punchBlocked = false;
        try {
            Reports.punchInUserApex(adminToken, '09:30:00', todayStr, 'Office');
        } catch (AuraHandledException ex) {
            punchBlocked = true;
        }
        System.assert(punchBlocked);

        Boolean taskBlocked = false;
        try {
            Tasks.createTask(adminToken, todayStr, 'Admin task', 'Desc', 60, '10:00', '11:00', 'Apex', '');
        } catch (AuraHandledException ex) {
            taskBlocked = true;
        }
        System.assert(taskBlocked);

        // Admin cannot reject themselves
        Boolean selfRejectBlocked = false;
        try {
            Users.rejectEmployee(adminToken, adminEmp.Id);
        } catch (AuraHandledException ex) {
            selfRejectBlocked = true;
        }
        System.assert(selfRejectBlocked);

        // Admin CAN update inactivity config within 5-480 range & manage employee lifecycle endpoints
        System.assertEquals(120, AppConfigService.updateInactivityTimeout(adminToken, 120));
        System.assert(Users.listEmployeesForAdmin(adminToken).size() >= 4);
        System.assertEquals(0, Users.listPendingRegistrations(adminToken).size());

        // Validation guards in adminCreateEmployee + happy-path rejectEmployee on Pending account
        System.assertEquals(false, Users.adminCreateEmployee(adminToken, '', 'Last', 'u@astreait.com', 'Employee').success);
        System.assertEquals(false, Users.adminCreateEmployee(adminToken, 'First', 'Last', 'bad@gmail.com', 'Employee').success);
        System.assertEquals(false, Users.adminCreateEmployee(adminToken, 'First', 'Last', 'emp1@astreait.com', 'Employee').success);
        System.assertEquals(false, Users.adminCreateEmployee(adminToken, 'First', 'Last', 'new@astreait.com', 'SuperUser').success);

        Employee__c pendingReg = new Employee__c(
            Name = 'Pending Reg',
            First_Name__c = 'Pending',
            Last_Name__c = 'Reg',
            Email__c = 'pending.reg@astreait.com',
            Normalized_Email__c = 'pending.reg@astreait.com',
            Role__c = 'Employee',
            Approval_Status__c = 'Pending',
            Active__c = false,
            Is_Credential_Active__c = true
        );
        insert pendingReg;
        System.assertEquals(1, Users.listPendingRegistrations(adminToken).size());
        AuthService.EmployeeSummaryDTO rejectedDto = Users.rejectEmployee(adminToken, pendingReg.Id);
        System.assertEquals('Rejected', rejectedDto.approvalStatus);
        System.assertEquals(false, rejectedDto.active);
        Boolean invalidRange = false;
        try {
            AppConfigService.updateInactivityTimeout(adminToken, 2);
        } catch (AuraHandledException ex) {
            invalidRange = true;
        }
        System.assert(invalidRange);
    }

    @IsTest
    static void testSecuredReportsAndMockedIntegrations() {
        Employee__c emp1 = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'emp1@astreait.com'];
        String token = seedSession(emp1.Id);
        String todayStr = String.valueOf(TimeZoneUtil.todayIST());

        insert new Timesheet_App_Config__c(
            SetupOwnerId = UserInfo.getOrganizationId(),
            Notification_Recipients__c = 'aman@astreait.com'
        );

        System.Test.setMock(HttpCalloutMock.class, new MockHttpSuccess());
        System.Test.startTest();
        List<Map<String, String>> states = ExternalAPICalls.getStatesByCountry(token, 'India');
        List<Map<String, String>> cities = ExternalAPICalls.getCityByState(token, 'India', 'Uttar Pradesh');
        DriveIntegration.uploadPunchInImage(token, EncodingUtil.base64Encode(Blob.valueOf('png')), 'punchin');
        System.Test.stopTest();

        System.assertEquals(1, states.size());
        System.assertEquals(1, cities.size());

        System.assertEquals(true, Reports.punchInUserApex(token, '09:30:00', todayStr, 'Office'));
        seedPhotoProofForSession(token, 'PUNCHOUT', todayStr);
        System.assertEquals(true, Reports.punchOutUserApex(token, '18:30:00', todayStr, true, true));
        System.assertEquals(1, Reports.filterReports(token, 'On Time', 'Office').size());
        System.assertEquals(1, Reports.filterReports(token, 'On Time', 'All').size());
        System.assertEquals(1, Reports.filterReports(token, 'All', 'Office').size());
        System.assertEquals(1, Reports.filterReports(token, 'All', 'All').size());
        System.assertEquals('true', Reports.getUserPunchStatus(token, todayStr).get('punchedOut'));
        System.assertEquals(1, Reports.getReportForThisWeek(token).size());
        System.assertEquals(0, Reports.getReportForLastWeek(token).size());
        System.assertEquals(0, Reports.getDailyTotal(token, todayStr));
        System.assertEquals('emp1@astreait.com', Users.getMyProfile(token).email);
        TSNotification.sendPasswordResetLink(
            'emp1@astreait.com',
            'Test Employee',
            'https://astreaitservices-1fb-dev-ed.develop.my.site.com/?action=resetPassword&token=synthetic',
            30
        );

        // Unsafe workMode filter rejected
        Boolean badFilter = false;
        try {
            Reports.filterReports(token, 'All', 'Office\' OR Id != null');
        } catch (AuraHandledException ex) {
            badFilter = true;
        }
        System.assert(badFilter);
    }

    @IsTest
    static void testDashboardPaginatedHistoryMandatoryDescAndAdminBoundary() {
        Employee__c emp2 = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'emp2@astreait.com'];
        Employee__c adminEmp = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'sysadmin@astreait.com'];
        String t2 = seedSession(emp2.Id);
        String adminTok = seedSession(adminEmp.Id);

        Datetime fixedNow = Datetime.newInstanceGmt(2026, 12, 15, 6, 30, 0); // 12:00 IST
        TimeZoneUtil.mockNow = fixedNow;
        Date todayIst = TimeZoneUtil.todayIST();
        String todayStr = String.valueOf(todayIst);

        // Admin blocked from Phase 5 personal dashboard & reports
        Boolean adminDashBlocked = false;
        try {
            Reports.getEmployeeDashboard(adminTok);
        } catch (AuraHandledException ex) {
            adminDashBlocked = true;
        }
        System.assert(adminDashBlocked);

        Boolean adminHistBlocked = false;
        try {
            Reports.getAttendanceHistory(adminTok, null, null, 'All', 'All', 10, 1);
        } catch (AuraHandledException ex) {
            adminHistBlocked = true;
        }
        System.assert(adminHistBlocked);

        Boolean adminTsBlocked = false;
        try {
            Tasks.getTimesheetReport(adminTok, null, null, 'All', 10, 1);
        } catch (AuraHandledException ex) {
            adminTsBlocked = true;
        }
        System.assert(adminTsBlocked);

        // Verify IST date boundary helpers (midnight / Sunday->Monday / null handling)
        System.assertEquals(null, TimeZoneUtil.dayOfWeekIST(null));
        System.assertEquals(null, TimeZoneUtil.istEpochMs(null, null));
        System.assertEquals(Date.newInstance(2026, 12, 14), TimeZoneUtil.weekStartMondayIST(Date.newInstance(2026, 12, 20)));
        TimeZoneUtil.mockNow = Datetime.newInstanceGmt(2026, 12, 15, 19, 0, 0); // 00:30 IST next day (Dec 16)
        System.assertEquals(Date.newInstance(2026, 12, 16), TimeZoneUtil.todayIST());
        TimeZoneUtil.mockNow = fixedNow;

        // Mandatory task description, time order, and 720-minute daily cap enforced
        Boolean blankDescBlocked = false;
        try {
            Tasks.createTask(t2, todayStr, 'No desc task', '   ', 60, '09:00', '10:00', 'LWC', '');
        } catch (AuraHandledException ex) {
            blankDescBlocked = true;
        }
        System.assert(blankDescBlocked);

        Boolean invalidOrderBlocked = false;
        try {
            Tasks.createTask(t2, todayStr, 'Bad span', 'Valid desc', 60, '11:00', '10:00', 'LWC', '');
        } catch (AuraHandledException ex) {
            invalidOrderBlocked = true;
        }
        System.assert(invalidOrderBlocked);

        System.assertEquals(true, Tasks.createTask(t2, todayStr, 'Build UI', 'Portal shell layout', 400, '09:00', '15:40', 'LWC', ''));
        Boolean dailyCapBlocked = false;
        try {
            Tasks.createTask(t2, todayStr, 'Overflow work', 'Exceeds 720', 330, '16:00', '21:30', 'Apex', '');
        } catch (AuraHandledException ex) {
            dailyCapBlocked = true;
        }
        System.assert(dailyCapBlocked);

        // Exact 720-minute boundary succeeds when cumulative == 720
        System.assertEquals(true, Tasks.createTask(t2, todayStr, 'Exact Cap Fill', 'Fills remainder to 720', 320, '16:00', '21:20', 'Apex', ''));
        System.assertEquals(2, Tasks.getDailyTimesheetEntries(t2, todayStr).size());

        // Backdated punch-in blocked
        Boolean backdatePunchBlocked = false;
        try {
            Reports.punchInUserApex(t2, '09:00:00', String.valueOf(todayIst.addDays(-1)), 'Office');
        } catch (AuraHandledException ex) {
            backdatePunchBlocked = true;
        }
        System.assert(backdatePunchBlocked);

        // Seed 6 historical attendance & timesheet records (> 5 LIMIT check)
        List<Punch_In_Out__c> histAtt = new List<Punch_In_Out__c>();
        List<TimeSheet__c> histTasks = new List<TimeSheet__c>();
        for (Integer i = 1; i <= 6; i++) {
            Date pastDate = todayIst.addDays(-i);
            histAtt.add(
                new Punch_In_Out__c(
                    Employee__c = emp2.Id,
                    Date__c = pastDate,
                    Day__c = TimeZoneUtil.dayOfWeekIST(pastDate),
                    Punch_In_Time__c = Time.newInstance(9, 0, 0, 0),
                    Punch_Out_Time__c = Time.newInstance(i == 1 ? 14 : 18, 30, 0, 0),
                    Work_Location__c = Math.mod(i, 2) == 0 ? 'Office' : 'Home',
                    On_Time__c = (i != 1),
                    Daily_Total_Time__c = 120
                )
            );
            histTasks.add(
                new TimeSheet__c(
                    Employee__c = emp2.Id,
                    Date__c = pastDate,
                    Day__c = TimeZoneUtil.dayOfWeekIST(pastDate),
                    Task__c = 'Historic Task ' + i,
                    Comment__c = 'Historic work ' + i,
                    Time__c = '120',
                    StartTime__c = Time.newInstance(10, 0, 0, 0),
                    EndTime__c = Time.newInstance(12, 0, 0, 0),
                    Category__c = Math.mod(i, 2) == 0 ? 'Apex' : 'LWC'
                )
            );
        }
        insert histAtt;
        insert histTasks;

        // Verify pagination returns all 6+ records across pages (no LIMIT 5 truncation)
        Reports.AttendanceReportResponse attPage1 = Reports.getAttendanceHistory(
            t2,
            String.valueOf(todayIst.addDays(-10)),
            todayStr,
            'All',
            'All',
            4,
            1
        );
        System.assertEquals(6, attPage1.totalRecords);
        System.assertEquals(2, attPage1.totalPages);
        System.assertEquals(4, attPage1.records.size());
        System.assertEquals(5, attPage1.onTimeDays);
        System.assertEquals(1, attPage1.earlyOutDays);

        Reports.AttendanceReportResponse attPage2 = Reports.getAttendanceHistory(
            t2,
            String.valueOf(todayIst.addDays(-10)),
            todayStr,
            'All',
            'All',
            4,
            2
        );
        System.assertEquals(2, attPage2.records.size());

        Tasks.TimesheetReportResponse tsReport = Tasks.getTimesheetReport(
            t2,
            String.valueOf(todayIst.addDays(-10)),
            todayStr,
            'All',
            5,
            1
        );
        System.assertEquals(8, tsReport.totalRecords);
        System.assertEquals(5, tsReport.entries.size());
        System.assertEquals(720 + (6 * 120), tsReport.totalMinutes);
        System.assert(tsReport.categoryBreakdown.size() >= 2);

        // Today punch-in at 09:30 IST (with server-side photo proof), check live dashboard elapsed = 150m at 12:00 IST
        seedPhotoProofForSession(t2, 'PUNCHIN', todayStr);
        System.assertEquals(true, Reports.punchInUserApex(t2, '09:30:00', todayStr, 'Home'));
        Reports.EmployeeDashboardDTO dashIn = Reports.getEmployeeDashboard(t2);
        System.assertEquals('Punched In', dashIn.attendanceStatus);
        System.assertEquals(150, dashIn.workedMinutesToday);
        System.assertEquals(540, dashIn.requiredDailyMinutes);
        System.assertEquals(390, dashIn.remainingMinutesToday);
        System.assertEquals(720, dashIn.todayLoggedMinutes);
        System.assertEquals(150 - 720, dashIn.attendanceVsLoggedDiffMinutes);
        System.assertEquals(2, Tasks.getDailyTimesheetEntries(t2, todayStr).size());

        // Punch out at 19:00 IST (with separate PUNCHOUT photo proof) & confirm today timesheet edit still permitted
        seedPhotoProofForSession(t2, 'PUNCHOUT', todayStr);
        System.assertEquals(true, Reports.punchOutUserApex(t2, '19:00:00', todayStr, true, false));
        System.assertEquals(false, Reports.punchOutUserApex(t2, '19:05:00', todayStr, true, false));
        Reports.EmployeeDashboardDTO dashOut = Reports.getEmployeeDashboard(t2);
        System.assertEquals('Punched Out', dashOut.attendanceStatus);
        System.assertEquals(570, dashOut.workedMinutesToday);
        System.assertEquals(0, dashOut.remainingMinutesToday);
        System.assertEquals(30, dashOut.overtimeMinutesToday);

        TimeSheet__c todayTask = [
            SELECT Id
            FROM TimeSheet__c
            WHERE Employee__c = :emp2.Id AND Date__c = :todayIst
            ORDER BY StartTime__c ASC
            LIMIT 1
        ];
        System.assertEquals(
            true,
            Tasks.updateTask(t2, todayTask.Id, 'Build UI', 'Post punch-out edit', 390, '09:00', '15:30', 'LWC', '')
        );
    }

    @IsTest
    static void testAttendancePhotoBypassUploadFailureAndReuseBlocked() {
        Employee__c emp1 = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'emp1@astreait.com'];
        Employee__c emp2 = [SELECT Id FROM Employee__c WHERE Normalized_Email__c = 'emp2@astreait.com'];
        String t1 = seedSession(emp1.Id);
        String t2 = seedSession(emp2.Id);
        String todayStr = String.valueOf(TimeZoneUtil.todayIST());

        // 1) Direct Apex call without prior Drive upload must fail
        Boolean missingPhotoBlocked = false;
        try {
            Reports.punchInUserApex(t1, '09:30:00', todayStr, 'Office');
        } catch (AuraHandledException ex) {
            missingPhotoBlocked = true;
        }
        System.assert(missingPhotoBlocked, 'Punch-in without photo upload must be rejected');

        // 2) Failed Drive upload must not issue photo proof
        System.Test.setMock(HttpCalloutMock.class, new MockHttpFailure());
        System.Test.startTest();
        Boolean uploadFailedBlocked = false;
        try {
            DriveIntegration.uploadPunchInImage(t1, EncodingUtil.base64Encode(Blob.valueOf('png')), 'punchin');
        } catch (AuraHandledException ex) {
            uploadFailedBlocked = true;
        }
        System.assert(uploadFailedBlocked);

        // 3) Upload succeeds for emp1 -> punchIn succeeds -> duplicate/cross-user/punchOut reuse blocked
        System.Test.setMock(HttpCalloutMock.class, new MockHttpSuccess());
        DriveIntegration.uploadPunchInImage(t1, EncodingUtil.base64Encode(Blob.valueOf('png')), 'punchin');
        System.Test.stopTest();

        // Cross-user emp2 cannot use emp1's photo proof
        Boolean crossUserPhotoBlocked = false;
        try {
            Reports.punchInUserApex(t2, '09:30:00', todayStr, 'Office');
        } catch (AuraHandledException ex) {
            crossUserPhotoBlocked = true;
        }
        System.assert(crossUserPhotoBlocked);

        // emp1 punches in and consumes PUNCHIN proof
        System.assertEquals(true, Reports.punchInUserApex(t1, '09:30:00', todayStr, 'Office'));

        // Reusing PUNCHIN proof for PUNCHOUT must fail (separate PUNCHOUT photo required)
        Boolean punchOutWithoutPhotoBlocked = false;
        try {
            Reports.punchOutUserApex(t1, '18:30:00', todayStr, true, false);
        } catch (AuraHandledException ex) {
            punchOutWithoutPhotoBlocked = true;
        }
        System.assert(punchOutWithoutPhotoBlocked, 'Punch-out must require its own separate photo proof');

        // Valid PUNCHOUT proof allows punch-out
        seedPhotoProofForSession(t1, 'PUNCHOUT', todayStr);
        System.assertEquals(true, Reports.punchOutUserApex(t1, '18:30:00', todayStr, true, false));
    }
}
