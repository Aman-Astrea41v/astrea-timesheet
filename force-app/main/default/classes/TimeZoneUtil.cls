public inherited sharing class TimeZoneUtil {
    public static final String APP_TIME_ZONE = 'Asia/Kolkata';
    private static final Long IST_OFFSET_MS = 19800000L;
    private static final Map<String, Integer> WEEKDAY_OFFSET_FROM_MONDAY = new Map<String, Integer>{
        'Monday' => 0,
        'Tuesday' => 1,
        'Wednesday' => 2,
        'Thursday' => 3,
        'Friday' => 4,
        'Saturday' => 5,
        'Sunday' => 6
    };

    @TestVisible
    private static Datetime mockNow;

    public static Datetime now() {
        return mockNow != null ? mockNow : System.now();
    }

    public static Date todayIST() {
        return Date.valueOf(now().format('yyyy-MM-dd', APP_TIME_ZONE));
    }

    public static String dayOfWeekIST(Date targetDate) {
        if (targetDate == null) {
            return null;
        }
        // Use noon GMT (17:30 IST) so date never shifts across running-user timezone offsets
        Datetime dt = Datetime.newInstanceGmt(targetDate.year(), targetDate.month(), targetDate.day(), 12, 0, 0);
        return dt.format('EEEE', APP_TIME_ZONE);
    }

    public static Date weekStartMondayIST(Date targetDate) {
        Date refDate = targetDate != null ? targetDate : todayIST();
        String dayName = dayOfWeekIST(refDate);
        Integer offset = WEEKDAY_OFFSET_FROM_MONDAY.containsKey(dayName)
            ? WEEKDAY_OFFSET_FROM_MONDAY.get(dayName)
            : 0;
        return refDate.addDays(-offset);
    }

    public static Long istEpochMs(Date targetDate, Time targetTime) {
        if (targetDate == null || targetTime == null) {
            return null;
        }
        return Datetime.newInstanceGmt(targetDate, targetTime).getTime() - IST_OFFSET_MS;
    }
}
