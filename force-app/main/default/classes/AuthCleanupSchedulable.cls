public without sharing class AuthCleanupSchedulable implements Schedulable {
    public static final String JOB_NAME = 'Timesheet Auth Cleanup Daily';

    public void execute(SchedulableContext sc) {
        purgeExpiredRecords(2000);
    }

    public static Id scheduleDailyCleanup(String cronExpression) {
        String existingCron = String.isBlank(cronExpression) ? '0 0 2 * * ?' : cronExpression;
        List<CronTrigger> existing = [
            SELECT Id
            FROM CronTrigger
            WHERE CronJobDetail.Name = :JOB_NAME AND State != 'DELETED'
            LIMIT 1
        ];
        if (!existing.isEmpty()) {
            return existing[0].Id;
        }
        return System.schedule(JOB_NAME, existingCron, new AuthCleanupSchedulable());
    }

    public static void purgeExpiredRecords(Integer maxRowsPerObject) {
        AppConfigService.SecurityConfig cfg = AppConfigService.getSecurityConfig();
        Datetime now = TimeZoneUtil.now();
        Datetime sessionCutoff = now.addDays(-cfg.sessionRetentionDays);
        Datetime challengeCutoff = now.addDays(-cfg.challengeRetentionDays);
        Datetime bucketCutoff = now.addDays(-1);

        List<Employee_Session__c> staleSessions = [
            SELECT Id
            FROM Employee_Session__c
            WHERE
                (Is_Revoked__c = true AND LastModifiedDate < :sessionCutoff)
                OR Expires_At__c < :sessionCutoff
            LIMIT :maxRowsPerObject
        ];
        if (!staleSessions.isEmpty()) {
            delete staleSessions;
        }

        List<Auth_Challenge__c> staleChallenges = [
            SELECT Id
            FROM Auth_Challenge__c
            WHERE
                (Is_Consumed__c = true AND Consumed_At__c < :challengeCutoff)
                OR Expires_At__c < :challengeCutoff
            LIMIT :maxRowsPerObject
        ];
        if (!staleChallenges.isEmpty()) {
            delete staleChallenges;
        }

        List<Auth_Rate_Bucket__c> staleBuckets = [
            SELECT Id
            FROM Auth_Rate_Bucket__c
            WHERE Window_Start__c < :bucketCutoff
            LIMIT :maxRowsPerObject
        ];
        if (!staleBuckets.isEmpty()) {
            delete staleBuckets;
        }
    }
}
