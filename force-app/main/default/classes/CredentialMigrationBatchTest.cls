@IsTest
private class CredentialMigrationBatchTest {
    @IsTest
    static void testExplicitLegacyAllowlistPreservesStatesAndSkipsMasked() {
        // Keep <= RECOMMENDED_BATCH_SCOPE (5) matching rows so Test.stopTest runs exactly 1 batch chunk
        Employee__c approvedLegacyCandidate = new Employee__c(
            Name = 'Legacy Short',
            First_Name__c = 'Legacy',
            Last_Name__c = 'Short',
            Email__c = 'Legacy.Short@ASTREAIT.com',
            Password__c = 'Abc@1234',
            Active__c = true
        );
        Employee__c rejectedReg = new Employee__c(
            Name = 'Rejected Reg',
            First_Name__c = 'Rejected',
            Last_Name__c = 'Reg',
            Email__c = 'rejected.reg@astreait.com',
            Password__c = 'RejPwd12',
            Approval_Status__c = 'Rejected',
            Active__c = false
        );
        Employee__c deactivatedLegacy = new Employee__c(
            Name = 'Inactive Legacy',
            First_Name__c = 'Inactive',
            Last_Name__c = 'Legacy',
            Email__c = 'former.emp@astreait.com',
            Password__c = 'OldPwd99',
            Approval_Status__c = 'Approved',
            Active__c = false
        );
        Employee__c maskedRec = new Employee__c(
            Name = 'Masked Rec',
            First_Name__c = 'Masked',
            Last_Name__c = 'Rec',
            Email__c = 'masked@astreait.com',
            Password__c = '**********',
            Approval_Status__c = 'Approved',
            Active__c = true
        );
        insert new List<Employee__c>{ approvedLegacyCandidate, rejectedReg, deactivatedLegacy, maskedRec };

        // Explicitly allowlist legacy candidate (+ intentionally include rejectedReg to verify Rejected guard)
        Set<Id> allowlist = new Set<Id>{ approvedLegacyCandidate.Id, rejectedReg.Id };

        System.Test.startTest();
        CredentialMigrationBatch batchJob = new CredentialMigrationBatch(allowlist);
        Database.executeBatch(batchJob, CredentialMigrationBatch.RECOMMENDED_BATCH_SCOPE);
        System.Test.stopTest();

        // 1. Explicitly identified active legacy candidate initializes to Approved / Employee & clears Password__c
        Employee__c migrated = [
            SELECT
                Password__c,
                Password_Hash__c,
                Password_Salt__c,
                Hash_Version__c,
                Is_Credential_Active__c,
                Approval_Status__c,
                Role__c,
                Active__c,
                Normalized_Email__c
            FROM Employee__c
            WHERE Id = :approvedLegacyCandidate.Id
        ];
        System.assertEquals(null, migrated.Password__c);
        System.assertNotEquals(null, migrated.Password_Hash__c);
        System.assertNotEquals(null, migrated.Password_Salt__c);
        System.assertEquals(PasswordHasher.CURRENT_VERSION, migrated.Hash_Version__c);
        System.assertEquals(true, migrated.Is_Credential_Active__c);
        System.assertEquals('Approved', migrated.Approval_Status__c);
        System.assertEquals('Employee', migrated.Role__c);
        System.assertNotEquals('Admin', migrated.Role__c);
        System.assertEquals('legacy.short@astreait.com', migrated.Normalized_Email__c);

        // Shorter migrated password continues to work after migration
        System.assertEquals(true, AuthController.login('legacy.short@astreait.com', 'Abc@1234').success);

        // 2. Rejected registration remains Rejected even if accidentally included in allowlist
        Employee__c rejectedAfter = [
            SELECT Approval_Status__c, Active__c, Password_Hash__c, Password__c
            FROM Employee__c
            WHERE Id = :rejectedReg.Id
        ];
        System.assertEquals('Rejected', rejectedAfter.Approval_Status__c);
        System.assertEquals(false, rejectedAfter.Active__c);
        System.assertEquals(null, rejectedAfter.Password_Hash__c);
        System.assertEquals('RejPwd12', rejectedAfter.Password__c);

        // 3. Approved inactive employee keeps Active__c = false and cannot log in
        Employee__c deactivatedAfter = [
            SELECT Active__c, Approval_Status__c, Password_Hash__c, Password__c
            FROM Employee__c
            WHERE Id = :deactivatedLegacy.Id
        ];
        System.assertEquals(false, deactivatedAfter.Active__c);
        System.assertEquals('Approved', deactivatedAfter.Approval_Status__c);
        System.assertNotEquals(null, deactivatedAfter.Password_Hash__c);
        System.assertEquals(null, deactivatedAfter.Password__c);
        System.assertEquals(false, AuthController.login('former.emp@astreait.com', 'OldPwd99').success);

        // 4. Masked record was NOT hashed or marked active
        Employee__c maskedAfter = [
            SELECT Password__c, Password_Hash__c, Is_Credential_Active__c
            FROM Employee__c
            WHERE Id = :maskedRec.Id
        ];
        System.assertEquals('**********', maskedAfter.Password__c);
        System.assertEquals(null, maskedAfter.Password_Hash__c);
        System.assertEquals(false, maskedAfter.Is_Credential_Active__c);
    }

    @IsTest
    static void testUnlistedPendingAndInactiveCandidatesNeverAutoApproved() {
        Employee__c unlistedActiveWithLegacyPwd = new Employee__c(
            Name = 'Unlisted Active',
            First_Name__c = 'Unlisted',
            Last_Name__c = 'Active',
            Email__c = 'unlisted.active@astreait.com',
            Password__c = 'Unlisted1',
            Approval_Status__c = 'Pending',
            Active__c = true
        );
        Employee__c genuinePending = new Employee__c(
            Name = 'Genuine Pending',
            First_Name__c = 'Genuine',
            Last_Name__c = 'Pending',
            Email__c = 'pending.reg@astreait.com',
            Password__c = 'PendPwd1',
            Approval_Status__c = 'Pending',
            Active__c = false
        );
        Employee__c inactiveAllowlistedPending = new Employee__c(
            Name = 'Inactive Pending',
            First_Name__c = 'Inactive',
            Last_Name__c = 'Pending',
            Email__c = 'inactive.pend@astreait.com',
            Password__c = 'InactPwd1',
            Approval_Status__c = 'Pending',
            Active__c = false
        );
        insert new List<Employee__c>{
            unlistedActiveWithLegacyPwd,
            genuinePending,
            inactiveAllowlistedPending
        };

        // Intentionally allowlist ONLY inactiveAllowlistedPending to verify Active__c != true prevents promotion;
        // leave unlistedActiveWithLegacyPwd & genuinePending outside allowlist to verify neither Active__c nor Password__c infers approval.
        System.Test.startTest();
        Database.executeBatch(
            new CredentialMigrationBatch(new Set<Id>{ inactiveAllowlistedPending.Id }),
            CredentialMigrationBatch.RECOMMENDED_BATCH_SCOPE
        );
        System.Test.stopTest();

        for (Employee__c emp : [
            SELECT Email__c, Approval_Status__c, Password_Hash__c, Password__c
            FROM Employee__c
            WHERE Id IN :new List<Id>{
                unlistedActiveWithLegacyPwd.Id,
                genuinePending.Id,
                inactiveAllowlistedPending.Id
            }
        ]) {
            System.assertEquals('Pending', emp.Approval_Status__c, 'Pending must never auto-promote: ' + emp.Email__c);
            System.assertEquals(null, emp.Password_Hash__c, 'Unapproved record must not be migrated: ' + emp.Email__c);
            System.assertNotEquals(null, emp.Password__c);
        }
    }
}
