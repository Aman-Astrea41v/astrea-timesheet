public without sharing class DriveIntegration {

    @AuraEnabled
    public static void uploadPunchInImage(String image,String email,String filename){
        try{
            Blob imageBlob = EncodingUtil.base64Decode(image);
            String timesheetFolderId = getOrCreateFolder('Timesheet', null);
            
            // FirstName + Employee Id for unique folder name

            String employeeFolderId = getOrCreateFolder(email, timesheetFolderId);
            uploadImageToFolder(imageBlob, fileName, employeeFolderId);
        }
        catch(Exception e){
            throw new AuraHandledException(e.getMessage());
        }
    }

    public static void uploadImageToFolder(Blob imageBlob,String fileName,String parentFolderId){
        Map<String,Object> data = new Map<String,Object>();
        data.put('name',fileName);
        data.put('parents',new List<String>{parentFolderId});

        String metadataJson = JSON.serialize(data);
        String boundary = '-------314159265358979323846';
        String delimiter = '\r\n--' + boundary + '\r\n';
        String closeDelimiter = '\r\n--' + boundary + '--';
        String body = delimiter + 'Content-Type: application/json\r\n\r\n' + metadataJson + delimiter + 
                        'Content-Type: image/png' + '\r\n' + 'Content-Transfer-Encoding: base64\r\n\r\n' + 
                        EncodingUtil.base64Encode(imageBlob) + closeDelimiter;
        HttpRequest req = new HttpRequest();
        req.setHeader('Content-Type', 'multipart/related; boundary="' + boundary + '"');
        req.setMethod('POST');
        req.setEndpoint('callout:Timesheet_Drive_Integration/upload/drive/v3/files?uploadType=multipart');
        req.setBody(body);
        req.setTimeout(60 * 1000);

        HttpResponse res = new Http().send(req);

        if (res.getStatusCode() >= 300) {
            throw new CalloutException(res.getBody());
        }
    }

    public static String getOrCreateFolder(String name, String parentId) {
        String folderId = findFolder(name, parentId);
        if (folderId == null) {
            folderId = createFolder(name, parentId);
        }
        return folderId;
    }

    public static String findFolder(String name, String parentId) {
        String query = 'name = \'' + name + '\' ' +
            'and mimeType = \'application/vnd.google-apps.folder\' ' +
            'and trashed = false';

        if (parentId != null) {
            query += ' and \'' + parentId + '\' in parents';
        }

        HttpRequest req = new HttpRequest();
        req.setEndpoint(
            'callout:Timesheet_Drive_Integration/drive/v3/files?q=' +
            EncodingUtil.urlEncode(query, 'UTF-8')
        );
        req.setMethod('GET');

        HttpResponse res = new Http().send(req);
        Map<String, Object> body = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
        List<Object> files = (List<Object>) body.get('files');

        if(!files.isEmpty()) {
            return (String) ((Map<String, Object>) files[0]).get('id');
        }
		
        return null;
    }

    
    public static String createFolder(String name, String parentId) {
        try{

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
            Map<String, Object> body = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
            
            return (String) body.get('id');
        }
        catch(Exception e){
            throw new AuraHandledException(e.getMessage());
        }
    }
}