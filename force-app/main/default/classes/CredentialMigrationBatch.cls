public without sharing class CredentialMigrationBatch implements Database.Batchable<SObject>, Database.Stateful {
    // Sized from Phase 4A PBKDF2-HMAC-SHA256 benchmark (3,229 ms sync / 10k iter):
    // 5 records ~= 16.1s async CPU, preserving >70% headroom below the 60,000 ms async limit.
    public static final Integer RECOMMENDED_BATCH_SCOPE = 5;

    private final Set<Id> approvedLegacyCandidateIds;

    public Integer migratedCount = 0;
    public Integer skippedMaskedCount = 0;
    public Integer skippedMissingCount = 0;
    public Integer skippedUnapprovedCount = 0;
    public Integer failedCount = 0;
    public List<Id> failedEmployeeIds = new List<Id>();

    public CredentialMigrationBatch() {
        this.approvedLegacyCandidateIds = new Set<Id>();
    }

    public CredentialMigrationBatch(Set<Id> approvedLegacyCandidateIds) {
        this.approvedLegacyCandidateIds = approvedLegacyCandidateIds == null
            ? new Set<Id>()
            : new Set<Id>(approvedLegacyCandidateIds);
    }

    public Database.QueryLocator start(Database.BatchableContext bc) {
        return Database.getQueryLocator([
            SELECT
                Id,
                Email__c,
                Normalized_Email__c,
                Password__c,
                Password_Hash__c,
                Password_Salt__c,
                Hash_Version__c,
                Approval_Status__c,
                Active__c,
                Role__c,
                Is_Credential_Active__c
            FROM Employee__c
            WHERE Password_Hash__c = null
        ]);
    }

    public void execute(Database.BatchableContext bc, List<Employee__c> scope) {
        List<Employee__c> updates = new List<Employee__c>();

        for (Employee__c emp : scope) {
            String legacyPwd = emp.Password__c;
            if (String.isEmpty(legacyPwd)) {
                skippedMissingCount++;
                continue;
            }
            // Abort record if executing user lacks "View Encrypted Data" (all asterisks masking)
            if (Pattern.matches('^\\*+$', legacyPwd)) {
                skippedMaskedCount++;
                failedEmployeeIds.add(emp.Id);
                continue;
            }

            // Preserve Rejected registrations unconditionally
            if (emp.Approval_Status__c == 'Rejected') {
                skippedUnapprovedCount++;
                continue;
            }

            // Never infer approval solely from Active__c or legacy Password__c presence.
            // Only explicitly approved accounts or explicitly allowlisted legacy candidates qualify.
            Boolean isExplicitLegacyCandidate = approvedLegacyCandidateIds.contains(emp.Id);
            Boolean isAlreadyApproved = (emp.Approval_Status__c == 'Approved');
            if (!isAlreadyApproved && !isExplicitLegacyCandidate) {
                skippedUnapprovedCount++;
                continue;
            }

            // Preserve inactive employees; never promote an inactive account to Approved.
            if (emp.Active__c != true && !isAlreadyApproved) {
                skippedUnapprovedCount++;
                continue;
            }

            PasswordHasher.HashResult hashed = PasswordHasher.hashPassword(legacyPwd);
            Boolean verified = PasswordHasher.verifyPassword(
                legacyPwd,
                hashed.hashHex,
                hashed.saltBase64,
                hashed.hashVersion
            );
            if (!verified) {
                failedCount++;
                failedEmployeeIds.add(emp.Id);
                continue;
            }

            Employee__c upd = new Employee__c(
                Id = emp.Id,
                Password_Hash__c = hashed.hashHex,
                Password_Salt__c = hashed.saltBase64,
                Hash_Version__c = hashed.hashVersion,
                Is_Credential_Active__c = true,
                Password_Reset_Required__c = false,
                Password__c = null
            );

            // Only explicitly identified active legacy candidates receive legacy initialization.
            // Existing Approval_Status__c ('Approved') and Role__c values are preserved; never grant Admin.
            if (isExplicitLegacyCandidate && emp.Active__c == true && !isAlreadyApproved) {
                upd.Approval_Status__c = 'Approved';
            }
            if (isExplicitLegacyCandidate && String.isBlank(emp.Role__c)) {
                upd.Role__c = 'Employee';
            }
            if (emp.Email__c != null) {
                String normalized = emp.Email__c.trim().toLowerCase();
                upd.Email__c = normalized;
                upd.Normalized_Email__c = normalized;
            }
            updates.add(upd);
        }

        if (!updates.isEmpty()) {
            Database.SaveResult[] results = Database.update(updates, false);
            for (Integer i = 0; i < results.size(); i++) {
                if (results[i].isSuccess()) {
                    migratedCount++;
                } else {
                    failedCount++;
                    failedEmployeeIds.add(updates[i].Id);
                }
            }
        }
    }

    public void finish(Database.BatchableContext bc) {
        // Never log or expose password values; summary counts only.
        System.debug(
            'CredentialMigrationBatch complete | migrated=' +
            migratedCount +
            ' | skippedMasked=' +
            skippedMaskedCount +
            ' | skippedMissing=' +
            skippedMissingCount +
            ' | skippedUnapproved=' +
            skippedUnapprovedCount +
            ' | failed=' +
            failedCount
        );
    }
}
