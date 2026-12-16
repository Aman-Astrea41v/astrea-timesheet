trigger EmployeeTrigger on Employee__c (before insert, before update) {
    for (Employee__c emp : Trigger.new) {
        if (emp.Email__c != null) {
            String normalized = emp.Email__c.trim().toLowerCase();
            emp.Email__c = normalized;
            emp.Normalized_Email__c = normalized;
        }
    }
}
