public without sharing class AppConfigService {
    public static final Integer DEFAULT_INACTIVITY_MINUTES = 60;
    public static final Integer MIN_INACTIVITY_MINUTES = 5;
    public static final Integer MAX_INACTIVITY_MINUTES = 480;
    public static final Integer DEFAULT_ABSOLUTE_HOURS = 12;
    public static final Integer DEFAULT_RESET_EXPIRY_MINUTES = 30;
    public static final Integer DEFAULT_ACTIVATION_EXPIRY_HOURS = 72;
    public static final Integer DEFAULT_CHALLENGE_MAX_ATTEMPTS = 5;
    public static final Integer DEFAULT_SESSION_RETENTION_DAYS = 30;
    public static final Integer DEFAULT_CHALLENGE_RETENTION_DAYS = 7;
    public static final Integer DEFAULT_REQUEST_WINDOW_SECONDS = 60;
    public static final Integer DEFAULT_MAX_REQUESTS_PER_WINDOW = 30;
    public static final String DEFAULT_SITE_BASE_URL = 'https://astreaitservices-1fb-dev-ed.develop.my.site.com';
    public static final String ALLOWED_EMAIL_DOMAIN = 'astreait.com';

    public class SecurityConfig {
        public Integer inactivityMinutes;
        public Integer absoluteHours;
        public Integer resetLinkExpiryMinutes;
        public Integer activationCodeExpiryHours;
        public Integer challengeMaxAttempts;
        public Integer sessionRetentionDays;
        public Integer challengeRetentionDays;
        public Integer requestWindowSeconds;
        public Integer maxRequestsPerWindow;
        public String siteBaseUrl;
        public List<String> notificationRecipients;
    }

    public static SecurityConfig getSecurityConfig() {
        // Always read organization-level defaults; never honor user-level overrides for security settings.
        Timesheet_App_Config__c cfg = Timesheet_App_Config__c.getOrgDefaults();
        SecurityConfig res = new SecurityConfig();

        Integer inactivity = (cfg != null && cfg.Session_Inactivity_Minutes__c != null)
            ? Integer.valueOf(cfg.Session_Inactivity_Minutes__c)
            : DEFAULT_INACTIVITY_MINUTES;
        if (inactivity < MIN_INACTIVITY_MINUTES || inactivity > MAX_INACTIVITY_MINUTES) {
            inactivity = DEFAULT_INACTIVITY_MINUTES;
        }
        res.inactivityMinutes = inactivity;

        res.absoluteHours = (cfg != null && cfg.Session_Absolute_Hours__c != null && cfg.Session_Absolute_Hours__c > 0)
            ? Integer.valueOf(cfg.Session_Absolute_Hours__c)
            : DEFAULT_ABSOLUTE_HOURS;

        res.resetLinkExpiryMinutes = (cfg != null && cfg.Reset_Link_Expiry_Minutes__c != null && cfg.Reset_Link_Expiry_Minutes__c > 0)
            ? Integer.valueOf(cfg.Reset_Link_Expiry_Minutes__c)
            : DEFAULT_RESET_EXPIRY_MINUTES;

        res.activationCodeExpiryHours = (cfg != null && cfg.Activation_Code_Expiry_Hours__c != null && cfg.Activation_Code_Expiry_Hours__c > 0)
            ? Integer.valueOf(cfg.Activation_Code_Expiry_Hours__c)
            : DEFAULT_ACTIVATION_EXPIRY_HOURS;

        res.challengeMaxAttempts = (cfg != null && cfg.Challenge_Max_Attempts__c != null && cfg.Challenge_Max_Attempts__c > 0)
            ? Integer.valueOf(cfg.Challenge_Max_Attempts__c)
            : DEFAULT_CHALLENGE_MAX_ATTEMPTS;

        res.sessionRetentionDays = (cfg != null && cfg.Session_Retention_Days__c != null && cfg.Session_Retention_Days__c > 0)
            ? Integer.valueOf(cfg.Session_Retention_Days__c)
            : DEFAULT_SESSION_RETENTION_DAYS;

        res.challengeRetentionDays = (cfg != null && cfg.Challenge_Retention_Days__c != null && cfg.Challenge_Retention_Days__c > 0)
            ? Integer.valueOf(cfg.Challenge_Retention_Days__c)
            : DEFAULT_CHALLENGE_RETENTION_DAYS;

        res.requestWindowSeconds = (cfg != null && cfg.Request_Window_Seconds__c != null && cfg.Request_Window_Seconds__c > 0)
            ? Integer.valueOf(cfg.Request_Window_Seconds__c)
            : DEFAULT_REQUEST_WINDOW_SECONDS;

        res.maxRequestsPerWindow = (cfg != null && cfg.Max_Requests_Per_Window__c != null && cfg.Max_Requests_Per_Window__c > 0)
            ? Integer.valueOf(cfg.Max_Requests_Per_Window__c)
            : DEFAULT_MAX_REQUESTS_PER_WINDOW;

        res.siteBaseUrl = (cfg != null && String.isNotBlank(cfg.Site_Base_Url__c))
            ? cfg.Site_Base_Url__c.trim().removeEnd('/')
            : DEFAULT_SITE_BASE_URL;

        res.notificationRecipients = new List<String>();
        if (cfg != null && String.isNotBlank(cfg.Notification_Recipients__c)) {
            for (String addr : cfg.Notification_Recipients__c.split(',')) {
                String cleanAddr = addr != null ? addr.trim().toLowerCase() : '';
                if (String.isNotBlank(cleanAddr) && cleanAddr.endsWith('@' + ALLOWED_EMAIL_DOMAIN)) {
                    res.notificationRecipients.add(cleanAddr);
                }
            }
        }
        return res;
    }

    @AuraEnabled
    public static Integer updateInactivityTimeout(String sessionToken, Integer inactivityMinutes) {
        AuthzService.requireAdmin(sessionToken);
        if (
            inactivityMinutes == null ||
            inactivityMinutes < MIN_INACTIVITY_MINUTES ||
            inactivityMinutes > MAX_INACTIVITY_MINUTES
        ) {
            throw new AuraHandledException(
                'Inactivity timeout must be between ' +
                MIN_INACTIVITY_MINUTES +
                ' and ' +
                MAX_INACTIVITY_MINUTES +
                ' minutes.'
            );
        }
        Timesheet_App_Config__c cfg = Timesheet_App_Config__c.getOrgDefaults();
        if (cfg == null) {
            cfg = new Timesheet_App_Config__c(SetupOwnerId = UserInfo.getOrganizationId());
        } else if (cfg.SetupOwnerId == null) {
            cfg.SetupOwnerId = UserInfo.getOrganizationId();
        }
        cfg.Session_Inactivity_Minutes__c = inactivityMinutes;
        upsert cfg;
        return inactivityMinutes;
    }
}
