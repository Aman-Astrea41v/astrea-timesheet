public without sharing class Reports {
    private static final Set<String> ALLOWED_WORK_MODES = new Set<String>{ 'Home', 'Office' };
    private static final Set<String> ALLOWED_ATTENDANCE_STATUSES = new Set<String>{
        'All',
        'On Time',
        'Early Out',
        'In Progress'
    };
    private static final Integer REQUIRED_DAILY_MINUTES = 540;
    private static final Integer DEFAULT_PAGE_SIZE = 25;
    private static final Integer MAX_PAGE_SIZE = 100;

    public class AttendanceRecordDTO {
        @AuraEnabled public Id id;
        @AuraEnabled public String workDate;
        @AuraEnabled public String dayName;
        @AuraEnabled public String punchInTime;
        @AuraEnabled public String punchOutTime;
        @AuraEnabled public Integer workedMinutes;
        @AuraEnabled public Integer requiredMinutes;
        @AuraEnabled public String workLocation;
        @AuraEnabled public Boolean onTime;
        @AuraEnabled public String statusLabel;
        @AuraEnabled public Integer dailyLoggedMinutes;
    }

    public class AttendanceReportResponse {
        @AuraEnabled public List<AttendanceRecordDTO> records;
        @AuraEnabled public Integer totalRecords;
        @AuraEnabled public Integer pageNumber;
        @AuraEnabled public Integer pageSize;
        @AuraEnabled public Integer totalPages;
        @AuraEnabled public Integer totalWorkedMinutes;
        @AuraEnabled public Integer onTimeDays;
        @AuraEnabled public Integer earlyOutDays;
        @AuraEnabled public Integer inProgressDays;
        @AuraEnabled public Integer officeDays;
        @AuraEnabled public Integer homeDays;
        @AuraEnabled public String startDate;
        @AuraEnabled public String endDate;
    }

    public class EmployeeDashboardDTO {
        @AuraEnabled public String todayDate;
        @AuraEnabled public String dayOfWeek;
        @AuraEnabled public String firstName;
        @AuraEnabled public String fullName;
        @AuraEnabled public Integer requiredDailyMinutes;
        @AuraEnabled public String attendanceStatus;
        @AuraEnabled public String punchInTime;
        @AuraEnabled public String punchOutTime;
        @AuraEnabled public String workLocation;
        @AuraEnabled public Boolean onTime;
        @AuraEnabled public Integer workedMinutesToday;
        @AuraEnabled public Integer remainingMinutesToday;
        @AuraEnabled public Integer overtimeMinutesToday;
        @AuraEnabled public Long punchInEpochMs;
        @AuraEnabled public Long serverNowEpochMs;
        @AuraEnabled public Integer todayLoggedMinutes;
        @AuraEnabled public Integer todayTaskCount;
        @AuraEnabled public Integer attendanceVsLoggedDiffMinutes;
        @AuraEnabled public String weekStartDate;
        @AuraEnabled public String weekEndDate;
        @AuraEnabled public Integer weeklyLoggedMinutes;
        @AuraEnabled public Integer weeklyAttendanceDays;
        @AuraEnabled public Integer weeklyCompletedDays;
        @AuraEnabled public List<Tasks.TimesheetEntryDTO> recentTodayTasks;
        @AuraEnabled public List<AttendanceRecordDTO> recentAttendance;
    }

    @AuraEnabled
    public static EmployeeDashboardDTO getEmployeeDashboard(String sessionToken) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        Datetime nowDt = TimeZoneUtil.now();
        Date todayIst = TimeZoneUtil.todayIST();
        Date weekStart = TimeZoneUtil.weekStartMondayIST(todayIst);
        Date weekEnd = weekStart.addDays(6);

        List<Punch_In_Out__c> weekAttendances = [
            SELECT
                Id,
                Date__c,
                Day__c,
                Punch_In_Time__c,
                Punch_Out_Time__c,
                Work_Location__c,
                On_Time__c,
                Daily_Total_Time__c
            FROM Punch_In_Out__c
            WHERE Employee__c = :ctx.employeeId AND Date__c >= :weekStart AND Date__c <= :weekEnd
            ORDER BY Date__c DESC
        ];

        List<Punch_In_Out__c> recentAttendanceRows = [
            SELECT
                Id,
                Date__c,
                Day__c,
                Punch_In_Time__c,
                Punch_Out_Time__c,
                Work_Location__c,
                On_Time__c,
                Daily_Total_Time__c
            FROM Punch_In_Out__c
            WHERE Employee__c = :ctx.employeeId
            ORDER BY Date__c DESC
            LIMIT 5
        ];

        List<TimeSheet__c> weekTasks = [
            SELECT
                Id,
                Task__c,
                Time__c,
                Date__c,
                Day__c,
                StartTime__c,
                EndTime__c,
                Comment__c,
                Category__c,
                Others_Category_Text__c
            FROM TimeSheet__c
            WHERE Employee__c = :ctx.employeeId AND Date__c >= :weekStart AND Date__c <= :weekEnd
            ORDER BY Date__c DESC, StartTime__c ASC, CreatedDate ASC
        ];

        Punch_In_Out__c todayAtt = null;
        Integer weekDays = 0;
        Integer weekCompleted = 0;
        for (Punch_In_Out__c att : weekAttendances) {
            if (att.Punch_In_Time__c != null) {
                weekDays++;
                if (att.Punch_Out_Time__c != null && att.On_Time__c == true) {
                    weekCompleted++;
                }
            }
            if (att.Date__c == todayIst) {
                todayAtt = att;
            }
        }

        Integer todayLogged = 0;
        Integer todayTaskCount = 0;
        Integer weeklyLogged = 0;
        List<Tasks.TimesheetEntryDTO> recentTodayTasks = new List<Tasks.TimesheetEntryDTO>();
        for (TimeSheet__c t : weekTasks) {
            Integer mins = safeMinutes(t.Time__c);
            weeklyLogged += mins;
            if (t.Date__c == todayIst) {
                todayLogged += mins;
                todayTaskCount++;
                if (recentTodayTasks.size() < 5) {
                    recentTodayTasks.add(Tasks.toEntryDTO(t, todayIst));
                }
            }
        }

        EmployeeDashboardDTO dto = new EmployeeDashboardDTO();
        dto.todayDate = String.valueOf(todayIst);
        dto.dayOfWeek = TimeZoneUtil.dayOfWeekIST(todayIst);
        dto.firstName = ctx.firstName;
        dto.fullName = ctx.fullName;
        dto.requiredDailyMinutes = REQUIRED_DAILY_MINUTES;
        dto.serverNowEpochMs = nowDt.getTime();
        dto.weekStartDate = String.valueOf(weekStart);
        dto.weekEndDate = String.valueOf(weekEnd);
        dto.weeklyLoggedMinutes = weeklyLogged;
        dto.weeklyAttendanceDays = weekDays;
        dto.weeklyCompletedDays = weekCompleted;
        dto.todayLoggedMinutes = todayLogged;
        dto.todayTaskCount = todayTaskCount;
        dto.recentTodayTasks = recentTodayTasks;

        if (todayAtt == null || todayAtt.Punch_In_Time__c == null) {
            dto.attendanceStatus = 'Not Punched In';
            dto.workedMinutesToday = 0;
            dto.remainingMinutesToday = REQUIRED_DAILY_MINUTES;
            dto.overtimeMinutesToday = 0;
            dto.onTime = false;
        } else {
            dto.punchInTime = formatTimeHMS(todayAtt.Punch_In_Time__c);
            dto.workLocation = todayAtt.Work_Location__c;
            dto.punchInEpochMs = TimeZoneUtil.istEpochMs(todayIst, todayAtt.Punch_In_Time__c);
            if (todayAtt.Punch_Out_Time__c != null) {
                dto.attendanceStatus = 'Punched Out';
                dto.punchOutTime = formatTimeHMS(todayAtt.Punch_Out_Time__c);
                dto.onTime = (todayAtt.On_Time__c == true);
                dto.workedMinutesToday = computeWorkedMinutes(todayIst, todayAtt.Punch_In_Time__c, todayAtt.Punch_Out_Time__c, nowDt);
            } else {
                dto.attendanceStatus = 'Punched In';
                dto.onTime = false;
                dto.workedMinutesToday = computeWorkedMinutes(todayIst, todayAtt.Punch_In_Time__c, null, nowDt);
            }
            dto.remainingMinutesToday = Math.max(0, REQUIRED_DAILY_MINUTES - dto.workedMinutesToday);
            dto.overtimeMinutesToday = Math.max(0, dto.workedMinutesToday - REQUIRED_DAILY_MINUTES);
        }
        dto.attendanceVsLoggedDiffMinutes = dto.workedMinutesToday - dto.todayLoggedMinutes;

        List<AttendanceRecordDTO> recentDtos = new List<AttendanceRecordDTO>();
        for (Punch_In_Out__c att : recentAttendanceRows) {
            recentDtos.add(toAttendanceDTO(att, nowDt));
        }
        dto.recentAttendance = recentDtos;
        return dto;
    }

    @AuraEnabled
    public static AttendanceReportResponse getAttendanceHistory(
        String sessionToken,
        String startDateStr,
        String endDateStr,
        String statusFilter,
        String workModeFilter,
        Integer pageSize,
        Integer pageNumber
    ) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        Date todayIst = TimeZoneUtil.todayIST();
        Date endDate = parseDateOrDefault(endDateStr, todayIst);
        Date startDate = parseDateOrDefault(startDateStr, endDate.addDays(-29));
        if (startDate > endDate) {
            throw new AuraHandledException('Start date cannot be after end date.');
        }

        String normalizedStatus = String.isBlank(statusFilter) ? 'All' : statusFilter;
        String normalizedMode = String.isBlank(workModeFilter) ? 'All' : workModeFilter;
        if (!ALLOWED_ATTENDANCE_STATUSES.contains(normalizedStatus)) {
            throw new AuraHandledException('Invalid attendance status filter.');
        }
        if (normalizedMode != 'All' && !ALLOWED_WORK_MODES.contains(normalizedMode)) {
            throw new AuraHandledException('Invalid work mode filter.');
        }

        Integer normalizedSize = (pageSize == null || pageSize <= 0)
            ? DEFAULT_PAGE_SIZE
            : Math.min(pageSize, MAX_PAGE_SIZE);
        Integer normalizedPage = (pageNumber == null || pageNumber <= 0) ? 1 : pageNumber;

        List<Punch_In_Out__c> allRows;
        if (normalizedMode != 'All') {
            allRows = [
                SELECT
                    Id,
                    Date__c,
                    Day__c,
                    Punch_In_Time__c,
                    Punch_Out_Time__c,
                    Work_Location__c,
                    On_Time__c,
                    Daily_Total_Time__c
                FROM Punch_In_Out__c
                WHERE
                    Employee__c = :ctx.employeeId
                    AND Date__c >= :startDate
                    AND Date__c <= :endDate
                    AND Work_Location__c = :normalizedMode
                ORDER BY Date__c DESC
                LIMIT 2000
            ];
        } else {
            allRows = [
                SELECT
                    Id,
                    Date__c,
                    Day__c,
                    Punch_In_Time__c,
                    Punch_Out_Time__c,
                    Work_Location__c,
                    On_Time__c,
                    Daily_Total_Time__c
                FROM Punch_In_Out__c
                WHERE Employee__c = :ctx.employeeId AND Date__c >= :startDate AND Date__c <= :endDate
                ORDER BY Date__c DESC
                LIMIT 2000
            ];
        }

        Datetime nowDt = TimeZoneUtil.now();
        List<AttendanceRecordDTO> filtered = new List<AttendanceRecordDTO>();
        Integer totalWorked = 0;
        Integer onTimeDays = 0;
        Integer earlyOutDays = 0;
        Integer inProgressDays = 0;
        Integer officeDays = 0;
        Integer homeDays = 0;

        for (Punch_In_Out__c row : allRows) {
            AttendanceRecordDTO dto = toAttendanceDTO(row, nowDt);
            if (normalizedStatus != 'All' && dto.statusLabel != normalizedStatus) {
                continue;
            }
            filtered.add(dto);
            totalWorked += dto.workedMinutes != null ? dto.workedMinutes : 0;
            if (dto.statusLabel == 'On Time') {
                onTimeDays++;
            } else if (dto.statusLabel == 'Early Out') {
                earlyOutDays++;
            } else if (dto.statusLabel == 'In Progress') {
                inProgressDays++;
            }
            if (dto.workLocation == 'Office') {
                officeDays++;
            } else if (dto.workLocation == 'Home') {
                homeDays++;
            }
        }

        Integer totalRecords = filtered.size();
        Integer totalPages = totalRecords == 0 ? 1 : (Integer) Math.ceil((Decimal) totalRecords / normalizedSize);
        if (normalizedPage > totalPages) {
            normalizedPage = totalPages;
        }
        Integer startIdx = (normalizedPage - 1) * normalizedSize;
        Integer endIdx = Math.min(startIdx + normalizedSize, totalRecords);

        List<AttendanceRecordDTO> pageRecords = new List<AttendanceRecordDTO>();
        for (Integer i = startIdx; i < endIdx; i++) {
            pageRecords.add(filtered[i]);
        }

        AttendanceReportResponse res = new AttendanceReportResponse();
        res.records = pageRecords;
        res.totalRecords = totalRecords;
        res.pageNumber = normalizedPage;
        res.pageSize = normalizedSize;
        res.totalPages = totalPages;
        res.totalWorkedMinutes = totalWorked;
        res.onTimeDays = onTimeDays;
        res.earlyOutDays = earlyOutDays;
        res.inProgressDays = inProgressDays;
        res.officeDays = officeDays;
        res.homeDays = homeDays;
        res.startDate = String.valueOf(startDate);
        res.endDate = String.valueOf(endDate);
        return res;
    }

    @AuraEnabled
    public static List<Punch_In_Out__c> filterReports(
        String sessionToken,
        String status,
        String workMode
    ) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        Id employeeId = ctx.employeeId;

        Boolean filterStatus = String.isNotBlank(status) && status != 'All';
        Boolean filterWorkMode = String.isNotBlank(workMode) && workMode != 'All';

        if (filterWorkMode && !ALLOWED_WORK_MODES.contains(workMode)) {
            throw new AuraHandledException('Invalid work mode filter.');
        }

        Boolean onTimeFlag = (status == 'On Time');
        if (!filterWorkMode && !filterStatus) {
            return [
                SELECT Id, Punch_In_Time__c, Punch_Out_Time__c, Date__c, Work_Location__c, On_Time__c
                FROM Punch_In_Out__c
                WHERE Employee__c = :employeeId
                ORDER BY Date__c DESC
                LIMIT 5
            ];
        } else if (!filterWorkMode && filterStatus) {
            return [
                SELECT Id, Punch_In_Time__c, Punch_Out_Time__c, Date__c, Work_Location__c, On_Time__c
                FROM Punch_In_Out__c
                WHERE Employee__c = :employeeId AND On_Time__c = :onTimeFlag
                ORDER BY Date__c DESC
                LIMIT 5
            ];
        } else if (filterWorkMode && !filterStatus) {
            return [
                SELECT Id, Punch_In_Time__c, Punch_Out_Time__c, Date__c, Work_Location__c, On_Time__c
                FROM Punch_In_Out__c
                WHERE Employee__c = :employeeId AND Work_Location__c = :workMode
                ORDER BY Date__c DESC
                LIMIT 5
            ];
        } else {
            return [
                SELECT Id, Punch_In_Time__c, Punch_Out_Time__c, Date__c, Work_Location__c, On_Time__c
                FROM Punch_In_Out__c
                WHERE
                    Employee__c = :employeeId
                    AND Work_Location__c = :workMode
                    AND On_Time__c = :onTimeFlag
                ORDER BY Date__c DESC
                LIMIT 5
            ];
        }
    }

    @AuraEnabled
    public static Decimal getDailyTotal(String sessionToken, String specificDate) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        Date reportDate = String.isBlank(specificDate) ? TimeZoneUtil.todayIST() : Date.valueOf(specificDate);
        List<Punch_In_Out__c> report = [
            SELECT Id, Daily_Total_Time__c
            FROM Punch_In_Out__c
            WHERE Employee__c = :ctx.employeeId AND Date__c = :reportDate
            LIMIT 1
        ];
        if (report.isEmpty() || report[0].Daily_Total_Time__c == null) {
            return 0;
        }
        return report[0].Daily_Total_Time__c;
    }

    @AuraEnabled
    public static List<Punch_In_Out__c> getReportForThisWeek(String sessionToken) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        return [
            SELECT Id, Punch_In_Time__c, Punch_Out_Time__c, Date__c, Work_Location__c, On_Time__c
            FROM Punch_In_Out__c
            WHERE Employee__c = :ctx.employeeId AND Date__c = THIS_WEEK
            ORDER BY Date__c ASC
            LIMIT 5
        ];
    }

    @AuraEnabled
    public static List<Punch_In_Out__c> getReportForLastWeek(String sessionToken) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        return [
            SELECT Id, Punch_In_Time__c, Punch_Out_Time__c, Date__c, Work_Location__c, On_Time__c
            FROM Punch_In_Out__c
            WHERE Employee__c = :ctx.employeeId AND Date__c = LAST_WEEK
            ORDER BY Date__c ASC
            LIMIT 5
        ];
    }

    @AuraEnabled
    public static Boolean punchInUserApex(
        String sessionToken,
        String punchInTime,
        String specificDate,
        String workMode
    ) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        if (!ALLOWED_WORK_MODES.contains(workMode)) {
            throw new AuraHandledException('Invalid work location.');
        }

        Date todayIst = TimeZoneUtil.todayIST();
        Date reportDate = parseDateOrDefault(specificDate, todayIst);
        if (reportDate != todayIst) {
            throw new AuraHandledException('Employees can only record attendance for the current IST date.');
        }
        Time punchInTimeReport = parseTimeString(punchInTime);

        List<Employee__c> empLocks = [SELECT Id FROM Employee__c WHERE Id = :ctx.employeeId LIMIT 1 FOR UPDATE];
        if (empLocks.isEmpty()) {
            return false;
        }

        List<Punch_In_Out__c> existingReport = [
            SELECT Id
            FROM Punch_In_Out__c
            WHERE Employee__c = :ctx.employeeId AND Date__c = :reportDate
            LIMIT 1
        ];
        if (!existingReport.isEmpty()) {
            return false;
        }

        Savepoint sp = Database.setSavepoint();
        try {
            consumePhotoVerificationProof(ctx.sessionId, 'PUNCHIN', String.valueOf(reportDate));
            Punch_In_Out__c report = new Punch_In_Out__c();
            report.Employee__c = ctx.employeeId;
            report.Punch_In_Time__c = punchInTimeReport;
            report.Date__c = reportDate;
            report.Day__c = TimeZoneUtil.dayOfWeekIST(reportDate);
            report.Work_Location__c = workMode;
            insert report;
        } catch (Exception ex) {
            Database.rollback(sp);
            if (ex instanceof AuraHandledException) {
                throw ex;
            }
            throw new AuraHandledException(ex.getMessage());
        }
        return true;
    }

    @AuraEnabled
    public static Boolean punchOutUserApex(
        String sessionToken,
        String punchOutTime,
        String specificDate,
        Boolean status,
        Boolean notifyEarlyPunchOut
    ) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        Date todayIst = TimeZoneUtil.todayIST();
        Date reportDate = parseDateOrDefault(specificDate, todayIst);
        if (reportDate != todayIst) {
            throw new AuraHandledException('Employees can only record attendance for the current IST date.');
        }
        Time punchOutTimeReport = parseTimeString(punchOutTime);

        List<Employee__c> empLocks = [SELECT Id FROM Employee__c WHERE Id = :ctx.employeeId LIMIT 1 FOR UPDATE];
        if (empLocks.isEmpty()) {
            return false;
        }

        List<Punch_In_Out__c> existingReport = [
            SELECT Id, Punch_In_Time__c, Punch_Out_Time__c, Work_Location__c, On_Time__c
            FROM Punch_In_Out__c
            WHERE Employee__c = :ctx.employeeId AND Date__c = :reportDate
            LIMIT 1
        ];
        if (existingReport.isEmpty() || existingReport[0].Punch_Out_Time__c != null) {
            return false;
        }

        Punch_In_Out__c rec = existingReport[0];
        Savepoint sp = Database.setSavepoint();
        try {
            consumePhotoVerificationProof(ctx.sessionId, 'PUNCHOUT', String.valueOf(reportDate));
            rec.Day__c = TimeZoneUtil.dayOfWeekIST(reportDate);
            rec.On_Time__c = (status == true);
            rec.Punch_Out_Time__c = punchOutTimeReport;
            update rec;
        } catch (Exception ex) {
            Database.rollback(sp);
            if (ex instanceof AuraHandledException) {
                throw ex;
            }
            throw new AuraHandledException(ex.getMessage());
        }

        if (notifyEarlyPunchOut == true) {
            TSNotification.sendEarlyPunchOutNotificationInternal(
                ctx,
                rec.Punch_In_Time__c != null ? String.valueOf(rec.Punch_In_Time__c) : '',
                punchOutTime,
                rec.Work_Location__c
            );
        }
        return true;
    }

    private static void consumePhotoVerificationProof(Id sessionId, String actionUpper, String dateStr) {
        String proofKey = DriveIntegration.buildPhotoProofKey(sessionId, actionUpper, dateStr);
        Datetime nowDt = TimeZoneUtil.now();
        List<Auth_Rate_Bucket__c> proofs = [
            SELECT Id, Window_Start__c, Request_Count__c
            FROM Auth_Rate_Bucket__c
            WHERE Bucket_Key__c = :proofKey
            LIMIT 1
            FOR UPDATE
        ];
        if (
            proofs.isEmpty() ||
            proofs[0].Request_Count__c == null ||
            proofs[0].Request_Count__c != 0 ||
            proofs[0].Window_Start__c == null ||
            proofs[0].Window_Start__c <= nowDt
        ) {
            throw new AuraHandledException(
                'PHOTO_VERIFICATION_REQUIRED: Live photograph verification is required before recording attendance.'
            );
        }
        proofs[0].Request_Count__c = 1;
        update proofs[0];
    }

    @AuraEnabled
    public static Map<String, String> getUserPunchStatus(String sessionToken, String specificDate) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        Date reportDate = String.isBlank(specificDate) ? TimeZoneUtil.todayIST() : Date.valueOf(specificDate);

        List<Punch_In_Out__c> report = [
            SELECT Punch_In_Time__c, Work_Location__c, Punch_Out_Time__c
            FROM Punch_In_Out__c
            WHERE Employee__c = :ctx.employeeId AND Date__c = :reportDate
            LIMIT 1
        ];

        if (report.isEmpty() || report[0].Punch_In_Time__c == null) {
            return new Map<String, String>{
                'punchedIn' => 'false',
                'punchInTime' => '',
                'workMode' => '',
                'punchOutTime' => '',
                'punchedOut' => 'false'
            };
        }

        Map<String, String> reportData = new Map<String, String>();
        if (report[0].Punch_Out_Time__c != null) {
            reportData.put('punchedOut', 'true');
            reportData.put('punchOutTime', String.valueOf(report[0].Punch_Out_Time__c));
        } else {
            reportData.put('punchedOut', 'false');
            reportData.put('punchOutTime', '');
        }
        reportData.put('punchedIn', 'true');
        reportData.put('punchInTime', String.valueOf(report[0].Punch_In_Time__c));
        reportData.put('workMode', report[0].Work_Location__c);
        return reportData;
    }

    private static Time parseTimeString(String timeStr) {
        if (String.isBlank(timeStr)) {
            throw new AuraHandledException('Time value is required.');
        }
        List<String> parts = timeStr.replace('Z', '').split(':');
        if (parts.size() < 2) {
            throw new AuraHandledException('Invalid time format.');
        }
        Integer hh = Integer.valueOf(parts[0]);
        Integer mm = Integer.valueOf(parts[1]);
        Integer ss = parts.size() >= 3 ? Integer.valueOf(parts[2].split('\\.')[0]) : 0;
        return Time.newInstance(hh, mm, ss, 0);
    }

    private static AttendanceRecordDTO toAttendanceDTO(Punch_In_Out__c rec, Datetime nowDt) {
        AttendanceRecordDTO dto = new AttendanceRecordDTO();
        dto.id = rec.Id;
        dto.workDate = rec.Date__c != null ? String.valueOf(rec.Date__c) : null;
        dto.dayName = String.isNotBlank(rec.Day__c) ? rec.Day__c : TimeZoneUtil.dayOfWeekIST(rec.Date__c);
        dto.punchInTime = formatTimeHMS(rec.Punch_In_Time__c);
        dto.punchOutTime = formatTimeHMS(rec.Punch_Out_Time__c);
        dto.requiredMinutes = REQUIRED_DAILY_MINUTES;
        dto.workLocation = rec.Work_Location__c;
        dto.onTime = (rec.On_Time__c == true);
        dto.dailyLoggedMinutes = rec.Daily_Total_Time__c != null ? Integer.valueOf(rec.Daily_Total_Time__c) : 0;
        dto.workedMinutes = computeWorkedMinutes(rec.Date__c, rec.Punch_In_Time__c, rec.Punch_Out_Time__c, nowDt);

        if (rec.Punch_In_Time__c == null) {
            dto.statusLabel = 'Not Punched In';
        } else if (rec.Punch_Out_Time__c == null) {
            dto.statusLabel = 'In Progress';
        } else {
            dto.statusLabel = dto.onTime ? 'On Time' : 'Early Out';
        }
        return dto;
    }

    private static Integer computeWorkedMinutes(Date d, Time punchIn, Time punchOut, Datetime nowDt) {
        if (d == null || punchIn == null) {
            return 0;
        }
        Long inMs = TimeZoneUtil.istEpochMs(d, punchIn);
        Long outMs = punchOut != null
            ? TimeZoneUtil.istEpochMs(d, punchOut)
            : (d == TimeZoneUtil.todayIST() ? nowDt.getTime() : inMs);
        if (outMs <= inMs) {
            return 0;
        }
        return (Integer) ((outMs - inMs) / 60000L);
    }

    private static String formatTimeHMS(Time t) {
        if (t == null) {
            return null;
        }
        String hh = t.hour() < 10 ? '0' + t.hour() : String.valueOf(t.hour());
        String mm = t.minute() < 10 ? '0' + t.minute() : String.valueOf(t.minute());
        String ss = t.second() < 10 ? '0' + t.second() : String.valueOf(t.second());
        return hh + ':' + mm + ':' + ss;
    }

    private static Date parseDateOrDefault(String dateStr, Date fallbackDate) {
        if (String.isBlank(dateStr)) {
            return fallbackDate;
        }
        try {
            return Date.valueOf(dateStr);
        } catch (Exception ex) {
            throw new AuraHandledException('Invalid date format. Expected YYYY-MM-DD.');
        }
    }

    private static Integer safeMinutes(String rawMinutes) {
        if (String.isBlank(rawMinutes)) {
            return 0;
        }
        try {
            return Integer.valueOf(rawMinutes.trim());
        } catch (Exception ex) {
            return 0;
        }
    }
}
