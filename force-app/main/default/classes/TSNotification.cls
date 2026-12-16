public without sharing class TSNotification {
    private static final String LOGO_URL =
        'https://astreaitservices-1fb-dev-ed--c.develop.vf.force.com/resource/1758613948000/astreaLogo';

    public static void sendPasswordResetLink(
        String emailTo,
        String employeeName,
        String resetUrl,
        Integer expiryMinutes
    ) {
        if (String.isBlank(emailTo) || String.isBlank(resetUrl)) {
            return;
        }
        String safeName = String.isBlank(employeeName) ? 'Employee' : employeeName.escapeHtml4();
        String safeUrl = resetUrl.escapeHtml4();
        String year = String.valueOf(TimeZoneUtil.todayIST().year());

        String htmlBody =
            '<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;background:#f9f9f9;margin:0;padding:20px;">' +
            '<div style="max-width:600px;margin:auto;background:#ffffff;padding:24px;border-radius:8px;">' +
            '<div style="text-align:center;margin-bottom:20px;">' +
            '<img src="' + LOGO_URL + '" alt="Astrea IT Services" height="56"/>' +
            '</div>' +
            '<h2 style="color:#222;">Password Reset Request</h2>' +
            '<p>Hello ' + safeName + ',</p>' +
            '<p>We received a request to reset your <strong>Astrea IT Timesheet</strong> password.</p>' +
            '<p style="margin:24px 0;"><a href="' + safeUrl + '" ' +
            'style="display:inline-block;background:#0176d3;color:#ffffff;padding:12px 24px;' +
            'border-radius:6px;text-decoration:none;font-weight:bold;">Reset Password</a></p>' +
            '<p>This single-use link expires in <strong>' + String.valueOf(expiryMinutes) + ' minutes</strong>.</p>' +
            '<p>If you did not request a password reset, you can safely ignore this email.</p>' +
            '<p style="margin-top:24px;font-size:12px;color:#777;border-top:1px solid #eee;padding-top:12px;">' +
            '&copy; ' + year + ' Astrea IT Services</p></div></body></html>';

        Messaging.SingleEmailMessage mail = new Messaging.SingleEmailMessage();
        mail.setToAddresses(new List<String>{ emailTo });
        mail.setSubject('Password Reset Request for TimeSheet');
        mail.setHtmlBody(htmlBody);
        Id oweId = resolveOrgWideEmailId();
        if (oweId != null) {
            mail.setOrgWideEmailAddressId(oweId);
        }
        Messaging.sendEmail(new List<Messaging.SingleEmailMessage>{ mail });
    }

    public static void sendEarlyPunchOutNotificationInternal(
        AuthzService.AuthContext ctx,
        String punchInTime,
        String punchOutTime,
        String workMode
    ) {
        AppConfigService.SecurityConfig cfg = AppConfigService.getSecurityConfig();
        if (cfg.notificationRecipients == null || cfg.notificationRecipients.isEmpty()) {
            return;
        }

        Map<String, String> userData = new Map<String, String>{
            'User Name' => ctx.fullName,
            'Email' => ctx.email,
            'Punch In Time' => String.isBlank(punchInTime) ? 'Not Punched In' : punchInTime,
            'Punch Out Time' => String.isBlank(punchOutTime) ? 'Not Punched Out' : punchOutTime,
            'Work Mode' => String.isBlank(workMode) ? 'Not Found' : workMode
        };

        List<Messaging.SingleEmailMessage> emails = new List<Messaging.SingleEmailMessage>();
        Id oweId = resolveOrgWideEmailId();

        for (String emailAddr : cfg.notificationRecipients) {
            Messaging.SingleEmailMessage mail = new Messaging.SingleEmailMessage();
            mail.setToAddresses(new List<String>{ emailAddr });
            mail.setSubject('Early Punch Out User Status');

            String htmlBody = '<html><body style="font-family:Arial, sans-serif;">';
            htmlBody += '<div style="background-color:#f4f4f4;padding:10px;text-align:center;">';
            htmlBody += '<img src="' + LOGO_URL + '" alt="Company Logo" style="height:60px;">';
            htmlBody += '</div>';
            htmlBody += '<h2 style="color:#333;">Hello Admin,</h2>';
            htmlBody += '<p>Punch Out Status:</p>';
            htmlBody += '<table style="border-collapse:collapse;width:100%;">';
            htmlBody += '<thead><tr style="background-color:#0070d2;color:white;">';
            htmlBody += '<th style="padding:8px;border:1px solid #ddd;text-align:left;">Field</th>';
            htmlBody += '<th style="padding:8px;border:1px solid #ddd;text-align:left;">Value</th></tr></thead><tbody>';

            for (String key : userData.keySet()) {
                String safeKey = key == null ? '' : key.escapeHtml4();
                String val = userData.get(key);
                String safeVal = val == null ? '' : val.escapeHtml4();
                htmlBody += '<tr>';
                htmlBody += '<td style="padding:8px;border:1px solid #ddd;">' + safeKey + '</td>';
                htmlBody += '<td style="padding:8px;border:1px solid #ddd;">' + safeVal + '</td>';
                htmlBody += '</tr>';
            }

            htmlBody += '</tbody></table>';
            htmlBody += '<p style="margin-top:20px;color:#555;">This is an automated message. Do not reply to this email.</p>';
            htmlBody += '<p style="color:#0070d2;">Regards,<br/>Astrea IT Services</p>';
            htmlBody += '</body></html>';

            mail.setHtmlBody(htmlBody);
            if (oweId != null) {
                mail.setOrgWideEmailAddressId(oweId);
            }
            emails.add(mail);
        }

        Messaging.sendEmail(emails);
    }

    private static Id resolveOrgWideEmailId() {
        List<OrgWideEmailAddress> owes = [
            SELECT Id
            FROM OrgWideEmailAddress
            WHERE Address = 'aman@astreait.com'
            LIMIT 1
        ];
        return owes.isEmpty() ? null : owes[0].Id;
    }
}
