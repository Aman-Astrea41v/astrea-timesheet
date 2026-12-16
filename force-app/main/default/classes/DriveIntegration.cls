public without sharing class DriveIntegration {
    private static final Integer PHOTO_PROOF_TTL_MINUTES = 10;

    @AuraEnabled
    public static void uploadPunchInImage(String sessionToken, String image, String punchStatus) {
        AuthzService.AuthContext ctx = AuthzService.requireEmployeePortalUserBeforeCallout(sessionToken);
        if (String.isBlank(image)) {
            throw new AuraHandledException('Image payload is required.');
        }
        String statusUpper = String.isBlank(punchStatus) ? '' : punchStatus.trim().toUpperCase();
        if (statusUpper != 'PUNCHIN' && statusUpper != 'PUNCHOUT') {
            throw new AuraHandledException('Invalid punch status.');
        }

        Date todayIst = TimeZoneUtil.todayIST();
        String todayStr = String.valueOf(todayIst);
        List<Punch_In_Out__c> existingToday = [
            SELECT Id, Punch_Out_Time__c
            FROM Punch_In_Out__c
            WHERE Employee__c = :ctx.employeeId AND Date__c = :todayIst
            LIMIT 1
        ];
        if (statusUpper == 'PUNCHIN' && !existingToday.isEmpty()) {
            throw new AuraHandledException('Attendance punch-in is already recorded for today.');
        }
        if (
            statusUpper == 'PUNCHOUT' &&
            (existingToday.isEmpty() || existingToday[0].Punch_Out_Time__c != null)
        ) {
            throw new AuraHandledException('Active punch-in record is required before punch-out.');
        }

        try {
            Blob imageBlob = EncodingUtil.base64Decode(image);
            if (imageBlob == null || imageBlob.size() == 0) {
                throw new AuraHandledException('Image payload cannot be empty.');
            }
            String timesheetFolderId = getOrCreateFolder('Timesheet', null);
            String folderDateName = todayStr;
            String dateFolderId = getOrCreateFolder(folderDateName, timesheetFolderId);
            String safeName = String.isBlank(ctx.fullName) ? String.valueOf(ctx.employeeId) : ctx.fullName;
            String filename = safeName + '-' + statusUpper + '.png';
            String uploadedFileId = uploadImageToFolder(imageBlob, filename, dateFolderId);
            if (String.isBlank(uploadedFileId)) {
                throw new AuraHandledException('Drive upload did not return a valid file reference.');
            }
            recordPhotoVerificationProof(ctx.sessionId, statusUpper, folderDateName);
        } catch (AuraHandledException e) {
            throw e;
        } catch (Exception e) {
            throw new AuraHandledException(e.getMessage());
        }
    }

    public static String buildPhotoProofKey(Id sessionId, String actionUpper, String dateStr) {
        return 'PPHOTO_' + String.valueOf(sessionId) + '_' + actionUpper + '_' + dateStr;
    }

    private static void recordPhotoVerificationProof(Id sessionId, String actionUpper, String dateStr) {
        String key = buildPhotoProofKey(sessionId, actionUpper, dateStr);
        Auth_Rate_Bucket__c proof = new Auth_Rate_Bucket__c(
            Bucket_Key__c = key,
            Window_Start__c = TimeZoneUtil.now().addMinutes(PHOTO_PROOF_TTL_MINUTES),
            Request_Count__c = 0
        );
        upsert proof Bucket_Key__c;
    }

    public static String uploadImageToFolder(Blob imageBlob, String fileName, String parentFolderId) {
        Map<String, Object> data = new Map<String, Object>();
        data.put('name', fileName);
        data.put('parents', new List<String>{ parentFolderId });

        String metadataJson = JSON.serialize(data);
        String boundary = '-------314159265358979323846';
        String delimiter = '\r\n--' + boundary + '\r\n';
        String closeDelimiter = '\r\n--' + boundary + '--';
        String body =
            delimiter +
            'Content-Type: application/json\r\n\r\n' +
            metadataJson +
            delimiter +
            'Content-Type: image/png\r\nContent-Transfer-Encoding: base64\r\n\r\n' +
            EncodingUtil.base64Encode(imageBlob) +
            closeDelimiter;

        HttpRequest req = new HttpRequest();
        req.setHeader('Content-Type', 'multipart/related; boundary="' + boundary + '"');
        req.setMethod('POST');
        req.setEndpoint('callout:Timesheet_Drive_Integration/upload/drive/v3/files?uploadType=multipart');
        req.setBody(body);
        req.setTimeout(60000);

        HttpResponse res = new Http().send(req);
        if (res.getStatusCode() >= 300) {
            throw new CalloutException('Drive upload failed: ' + res.getStatusCode());
        }
        Map<String, Object> resBody = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
        return resBody != null ? (String) resBody.get('id') : null;
    }

    public static String getOrCreateFolder(String name, String parentId) {
        String folderId = findFolder(name, parentId);
        if (folderId == null) {
            folderId = createFolder(name, parentId);
        }
        return folderId;
    }

    public static String findFolder(String name, String parentId) {
        String escapedName = String.escapeSingleQuotes(name);
        String query =
            'name = \'' +
            escapedName +
            '\' and mimeType = \'application/vnd.google-apps.folder\' and trashed = false';
        if (parentId != null) {
            query += ' and \'' + String.escapeSingleQuotes(parentId) + '\' in parents';
        }

        HttpRequest req = new HttpRequest();
        req.setEndpoint(
            'callout:Timesheet_Drive_Integration/drive/v3/files?q=' + EncodingUtil.urlEncode(query, 'UTF-8')
        );
        req.setMethod('GET');

        HttpResponse res = new Http().send(req);
        if (res.getStatusCode() >= 300) {
            throw new CalloutException('Drive folder lookup failed: ' + res.getStatusCode());
        }
        Map<String, Object> body = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
        List<Object> files = (List<Object>) body.get('files');
        if (files != null && !files.isEmpty()) {
            return (String) ((Map<String, Object>) files[0]).get('id');
        }
        return null;
    }

    public static String createFolder(String name, String parentId) {
        Map<String, Object> metadata = new Map<String, Object>{
            'name' => name,
            'mimeType' => 'application/vnd.google-apps.folder'
        };
        if (parentId != null) {
            metadata.put('parents', new List<String>{ parentId });
        }

        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Timesheet_Drive_Integration/drive/v3/files');
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(metadata));

        HttpResponse res = new Http().send(req);
        if (res.getStatusCode() >= 300) {
            throw new CalloutException('Drive folder creation failed: ' + res.getStatusCode());
        }
        Map<String, Object> body = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
        return (String) body.get('id');
    }
}
