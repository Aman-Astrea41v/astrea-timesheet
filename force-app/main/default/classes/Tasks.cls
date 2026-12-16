public without sharing class Tasks {
    private static final Integer MAX_DAILY_LOGGED_MINUTES = 720;
    private static final Integer DEFAULT_PAGE_SIZE = 25;
    private static final Integer MAX_PAGE_SIZE = 100;

    public class TimesheetEntryDTO {
        @AuraEnabled public Id id;
        @AuraEnabled public String taskName;
        @AuraEnabled public String description;
        @AuraEnabled public Integer durationMinutes;
        @AuraEnabled public String workDate;
        @AuraEnabled public String dayName;
        @AuraEnabled public String startTime;
        @AuraEnabled public String endTime;
        @AuraEnabled public String category;
        @AuraEnabled public String otherCategory;
        @AuraEnabled public Boolean canEdit;
    }

    public class CategorySummaryDTO {
        @AuraEnabled public String category;
        @AuraEnabled public Integer totalMinutes;
        @AuraEnabled public Integer entryCount;
    }

    public class TimesheetReportResponse {
        @AuraEnabled public List<TimesheetEntryDTO> entries;
        @AuraEnabled public List<CategorySummaryDTO> categoryBreakdown;
        @AuraEnabled public Integer totalMinutes;
        @AuraEnabled public Integer totalRecords;
        @AuraEnabled public Integer pageNumber;
        @AuraEnabled public Integer pageSize;
        @AuraEnabled public Integer totalPages;
        @AuraEnabled public String startDate;
        @AuraEnabled public String endDate;
    }

    @AuraEnabled
    public static List<TimeSheet__c> getAllTasks(String sessionToken, String specificDate) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        Date taskDate = String.isBlank(specificDate) ? TimeZoneUtil.todayIST() : Date.valueOf(specificDate);
        return [
            SELECT Id, Task__c, Time__c, StartTime__c, EndTime__c, Comment__c, Category__c, Others_Category_Text__c
            FROM TimeSheet__c
            WHERE Employee__c = :ctx.employeeId AND Date__c = :taskDate
            ORDER BY StartTime__c ASC, CreatedDate ASC
        ];
    }

    @AuraEnabled
    public static List<TimesheetEntryDTO> getDailyTimesheetEntries(String sessionToken, String specificDate) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        Date todayIst = TimeZoneUtil.todayIST();
        Date taskDate = parseDateOrDefault(specificDate, todayIst);

        List<TimeSheet__c> records = [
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
            WHERE Employee__c = :ctx.employeeId AND Date__c = :taskDate
            ORDER BY StartTime__c ASC, CreatedDate ASC
        ];

        List<TimesheetEntryDTO> result = new List<TimesheetEntryDTO>();
        for (TimeSheet__c rec : records) {
            result.add(toEntryDTO(rec, todayIst));
        }
        return result;
    }

    @AuraEnabled
    public static TimesheetReportResponse getTimesheetReport(
        String sessionToken,
        String startDateStr,
        String endDateStr,
        String categoryFilter,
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

        Integer normalizedSize = (pageSize == null || pageSize <= 0)
            ? DEFAULT_PAGE_SIZE
            : Math.min(pageSize, MAX_PAGE_SIZE);
        Integer normalizedPage = (pageNumber == null || pageNumber <= 0) ? 1 : pageNumber;

        Boolean filterByCategory = String.isNotBlank(categoryFilter) && categoryFilter != 'All';
        List<TimeSheet__c> rows;
        if (filterByCategory) {
            rows = [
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
                WHERE
                    Employee__c = :ctx.employeeId
                    AND Date__c >= :startDate
                    AND Date__c <= :endDate
                    AND Category__c = :categoryFilter
                ORDER BY Date__c DESC, StartTime__c DESC, CreatedDate DESC
                LIMIT 2000
            ];
        } else {
            rows = [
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
                WHERE Employee__c = :ctx.employeeId AND Date__c >= :startDate AND Date__c <= :endDate
                ORDER BY Date__c DESC, StartTime__c DESC, CreatedDate DESC
                LIMIT 2000
            ];
        }

        Integer totalMinutes = 0;
        Map<String, CategorySummaryDTO> categoryTotals = new Map<String, CategorySummaryDTO>();
        for (TimeSheet__c row : rows) {
            Integer mins = parseMinutesSafe(row.Time__c);
            totalMinutes += mins;
            String catKey = String.isNotBlank(row.Category__c) ? row.Category__c : 'Uncategorized';
            CategorySummaryDTO bucket = categoryTotals.get(catKey);
            if (bucket == null) {
                bucket = new CategorySummaryDTO();
                bucket.category = catKey;
                bucket.totalMinutes = 0;
                bucket.entryCount = 0;
                categoryTotals.put(catKey, bucket);
            }
            bucket.totalMinutes += mins;
            bucket.entryCount += 1;
        }

        Integer totalRecords = rows.size();
        Integer totalPages = totalRecords == 0 ? 1 : (Integer) Math.ceil((Decimal) totalRecords / normalizedSize);
        if (normalizedPage > totalPages) {
            normalizedPage = totalPages;
        }
        Integer startIdx = (normalizedPage - 1) * normalizedSize;
        Integer endIdx = Math.min(startIdx + normalizedSize, totalRecords);

        List<TimesheetEntryDTO> pageEntries = new List<TimesheetEntryDTO>();
        for (Integer i = startIdx; i < endIdx; i++) {
            pageEntries.add(toEntryDTO(rows[i], todayIst));
        }

        TimesheetReportResponse res = new TimesheetReportResponse();
        res.entries = pageEntries;
        res.categoryBreakdown = categoryTotals.values();
        res.totalMinutes = totalMinutes;
        res.totalRecords = totalRecords;
        res.pageNumber = normalizedPage;
        res.pageSize = normalizedSize;
        res.totalPages = totalPages;
        res.startDate = String.valueOf(startDate);
        res.endDate = String.valueOf(endDate);
        return res;
    }

    public static TimesheetEntryDTO toEntryDTO(TimeSheet__c rec, Date todayIst) {
        TimesheetEntryDTO dto = new TimesheetEntryDTO();
        dto.id = rec.Id;
        dto.taskName = rec.Task__c;
        dto.description = rec.Comment__c;
        dto.durationMinutes = parseMinutesSafe(rec.Time__c);
        dto.workDate = rec.Date__c != null ? String.valueOf(rec.Date__c) : null;
        dto.dayName = rec.Day__c;
        dto.startTime = formatTimeHM(rec.StartTime__c);
        dto.endTime = formatTimeHM(rec.EndTime__c);
        dto.category = rec.Category__c;
        dto.otherCategory = rec.Others_Category_Text__c;
        dto.canEdit = (rec.Date__c != null && rec.Date__c == todayIst);
        return dto;
    }

    public static void updateDailyTotal(Id employeeId, Date specificDate) {
        List<Punch_In_Out__c> reports = [
            SELECT Id, Daily_Total_Time__c
            FROM Punch_In_Out__c
            WHERE Employee__c = :employeeId AND Date__c = :specificDate
            LIMIT 1
        ];
        if (reports.isEmpty()) {
            return;
        }

        List<TimeSheet__c> allTasks = [
            SELECT Id, Time__c
            FROM TimeSheet__c
            WHERE Date__c = :specificDate AND Employee__c = :employeeId
        ];
        Decimal total = 0;
        for (TimeSheet__c task : allTasks) {
            if (String.isNotBlank(task.Time__c)) {
                total += Integer.valueOf(task.Time__c);
            }
        }
        reports[0].Daily_Total_Time__c = total;
        update reports[0];
    }

    @AuraEnabled
    public static Boolean createTask(
        String sessionToken,
        String specificDate,
        String taskName,
        String taskDescription,
        Integer Duration,
        String startTime,
        String endTime,
        String category,
        String otherCategory
    ) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        if (
            String.isBlank(taskName) ||
            String.isBlank(taskDescription) ||
            Duration == null ||
            Duration <= 0 ||
            Duration > MAX_DAILY_LOGGED_MINUTES
        ) {
            throw new AuraHandledException('Task name, description, and valid duration (1-720 minutes) are required.');
        }

        Date todayIst = TimeZoneUtil.todayIST();
        Date taskDate = parseDateOrDefault(specificDate, todayIst);
        if (taskDate != todayIst) {
            throw new AuraHandledException('Timesheet entries can only be created for the current IST date.');
        }
        Time sTime = parseTimeHM(startTime);
        Time eTime = parseTimeHM(endTime);
        if (eTime <= sTime) {
            throw new AuraHandledException('End time must be after start time.');
        }

        Savepoint sp = Database.setSavepoint();
        try {
            enforceDailyDurationCap(ctx.employeeId, taskDate, Duration, null);

            TimeSheet__c task = new TimeSheet__c();
            task.Employee__c = ctx.employeeId;
            task.Date__c = taskDate;
            task.Task__c = taskName.trim();
            task.Comment__c = taskDescription.trim();
            task.Time__c = String.valueOf(Duration);
            task.StartTime__c = sTime;
            task.EndTime__c = eTime;
            task.Category__c = category;
            task.Others_Category_Text__c = otherCategory;
            task.Day__c = TimeZoneUtil.dayOfWeekIST(taskDate);
            insert task;

            updateDailyTotal(ctx.employeeId, taskDate);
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
    public static Boolean updateTask(
        String sessionToken,
        String taskId,
        String taskName,
        String taskDescription,
        Integer Duration,
        String startTime,
        String endTime,
        String category,
        String otherCategory
    ) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUser(sessionToken);
        if (String.isBlank(taskId)) {
            throw new AuraHandledException('Task ID is required.');
        }
        if (
            String.isBlank(taskName) ||
            String.isBlank(taskDescription) ||
            Duration == null ||
            Duration <= 0 ||
            Duration > MAX_DAILY_LOGGED_MINUTES
        ) {
            throw new AuraHandledException('Task name, description, and valid duration (1-720 minutes) are required.');
        }

        List<TimeSheet__c> existingTasks = [
            SELECT Id, Employee__c, Date__c
            FROM TimeSheet__c
            WHERE Id = :taskId AND Employee__c = :ctx.employeeId
            LIMIT 1
        ];
        if (existingTasks.isEmpty()) {
            throw new AuraHandledException('Task not found or access denied.');
        }

        TimeSheet__c existingTask = existingTasks[0];
        if (existingTask.Date__c != TimeZoneUtil.todayIST()) {
            throw new AuraHandledException('Only current-day timesheet entries can be edited.');
        }
        Time sTime = parseTimeHM(startTime);
        Time eTime = parseTimeHM(endTime);
        if (eTime <= sTime) {
            throw new AuraHandledException('End time must be after start time.');
        }

        Savepoint sp = Database.setSavepoint();
        try {
            enforceDailyDurationCap(ctx.employeeId, existingTask.Date__c, Duration, existingTask.Id);

            existingTask.Task__c = taskName.trim();
            existingTask.Comment__c = taskDescription.trim();
            existingTask.Time__c = String.valueOf(Duration);
            existingTask.StartTime__c = sTime;
            existingTask.EndTime__c = eTime;
            existingTask.Category__c = category;
            existingTask.Others_Category_Text__c = otherCategory;
            update existingTask;

            updateDailyTotal(ctx.employeeId, existingTask.Date__c);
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
    public static Boolean deleteTask(String sessionToken, String taskId) {
        AuthzService.requireEmployeePortalUser(sessionToken);
        throw new AuraHandledException('FORBIDDEN_ACTION: Employees cannot delete timesheet entries.');
    }

    private static void enforceDailyDurationCap(
        Id employeeId,
        Date taskDate,
        Integer addedMinutes,
        Id excludeTaskId
    ) {
        // Lock parent Employee__c so concurrent create/update requests serialize daily cap checks cleanly
        List<Employee__c> empLocks = [
            SELECT Id
            FROM Employee__c
            WHERE Id = :employeeId
            LIMIT 1
            FOR UPDATE
        ];
        if (empLocks.isEmpty()) {
            throw new AuraHandledException('Employee record not found.');
        }

        Integer existingTotal = 0;
        for (TimeSheet__c row : [
            SELECT Id, Time__c
            FROM TimeSheet__c
            WHERE Employee__c = :employeeId AND Date__c = :taskDate
        ]) {
            if (excludeTaskId != null && row.Id == excludeTaskId) {
                continue;
            }
            existingTotal += parseMinutesSafe(row.Time__c);
        }
        if (existingTotal + addedMinutes > MAX_DAILY_LOGGED_MINUTES) {
            throw new AuraHandledException(
                'Total daily logged time cannot exceed 720 minutes (12 hours).'
            );
        }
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

    private static Integer parseMinutesSafe(String rawMinutes) {
        if (String.isBlank(rawMinutes)) {
            return 0;
        }
        try {
            return Integer.valueOf(rawMinutes.trim());
        } catch (Exception ex) {
            return 0;
        }
    }

    private static String formatTimeHM(Time t) {
        if (t == null) {
            return null;
        }
        String hh = t.hour() < 10 ? '0' + t.hour() : String.valueOf(t.hour());
        String mm = t.minute() < 10 ? '0' + t.minute() : String.valueOf(t.minute());
        return hh + ':' + mm;
    }

    private static Time parseTimeHM(String timeStr) {
        if (String.isBlank(timeStr)) {
            throw new AuraHandledException('Time value is required.');
        }
        List<String> parts = timeStr.split(':');
        if (parts.size() < 2) {
            throw new AuraHandledException('Invalid time format.');
        }
        return Time.newInstance(Integer.valueOf(parts[0]), Integer.valueOf(parts[1]), 0, 0);
    }
}
