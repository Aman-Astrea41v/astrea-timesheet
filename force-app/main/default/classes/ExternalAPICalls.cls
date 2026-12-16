public without sharing class ExternalAPICalls {
    @AuraEnabled
    public static List<Map<String, String>> getStatesByCountry(String sessionToken, String countryName) {
        AuthzService.requireSessionBeforeCallout(sessionToken);
        List<Map<String, String>> statesList = new List<Map<String, String>>();
        if (String.isBlank(countryName)) {
            return statesList;
        }

        try {
            HttpRequest req = new HttpRequest();
            String url =
                'https://countriesnow.space/api/v0.1/countries/states/q?country=' +
                EncodingUtil.urlEncode(countryName.trim(), 'UTF-8');
            req.setEndpoint(url);
            req.setMethod('GET');

            HttpResponse res = new Http().send(req);
            if (res.getStatusCode() == 200) {
                Map<String, Object> root = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
                if (root != null && root.get('error') == false) {
                    Map<String, Object> data = (Map<String, Object>) root.get('data');
                    List<Object> states = data != null ? (List<Object>) data.get('states') : null;
                    if (states != null) {
                        for (Object sObj : states) {
                            Map<String, Object> stateMap = (Map<String, Object>) sObj;
                            statesList.add(
                                new Map<String, String>{
                                    'label' => (String) stateMap.get('name'),
                                    'value' => (String) stateMap.get('state_code')
                                }
                            );
                        }
                    }
                }
            }
        } catch (Exception e) {
            System.debug('Error fetching states: ' + e.getMessage());
        }
        return statesList;
    }

    @AuraEnabled
    public static List<Map<String, String>> getCityByState(
        String sessionToken,
        String countryName,
        String state
    ) {
        AuthzService.requireSessionBeforeCallout(sessionToken);
        List<Map<String, String>> cityList = new List<Map<String, String>>();
        if (String.isBlank(countryName) || String.isBlank(state)) {
            return cityList;
        }

        try {
            HttpRequest req = new HttpRequest();
            String url =
                'https://countriesnow.space/api/v0.1/countries/state/cities/q?state=' +
                EncodingUtil.urlEncode(state.trim(), 'UTF-8') +
                '&country=' +
                EncodingUtil.urlEncode(countryName.trim(), 'UTF-8');
            req.setEndpoint(url);
            req.setMethod('GET');

            HttpResponse res = new Http().send(req);
            if (res.getStatusCode() == 200) {
                Map<String, Object> root = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
                List<Object> cities = root != null ? (List<Object>) root.get('data') : null;
                if (cities != null) {
                    for (Object cityObj : cities) {
                        String cityName = (String) cityObj;
                        cityList.add(new Map<String, String>{ 'label' => cityName, 'value' => cityName });
                    }
                }
            }
        } catch (Exception e) {
            System.debug('Error fetching cities: ' + e.getMessage());
        }
        return cityList;
    }
}
