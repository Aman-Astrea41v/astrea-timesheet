@IsTest
private class PasswordHasherTest {
    @IsTest
    static void testPublishedPbkdf2HmacSha256TestVectors() {
        Blob salt = Blob.valueOf('salt');
        System.assertEquals(
            '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b',
            PasswordHasher.derivePbkdf2HmacSha256Hex('password', salt, 1)
        );
        System.assertEquals(
            'ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43',
            PasswordHasher.derivePbkdf2HmacSha256Hex('password', salt, 2)
        );
        System.assertEquals(
            'c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a',
            PasswordHasher.derivePbkdf2HmacSha256Hex('password', salt, 4096)
        );
    }

    @IsTest
    static void testHashAndVerifyUnicodeAndUniqueSalts() {
        String passphrase = 'correct horse battery staple with unicode 🔑';
        PasswordHasher.HashResult r1 = PasswordHasher.hashPassword(passphrase);
        PasswordHasher.HashResult r2 = PasswordHasher.hashPassword(passphrase);

        System.assertNotEquals(r1.saltBase64, r2.saltBase64, 'Salts must be unique per hash');
        System.assertNotEquals(r1.hashHex, r2.hashHex, 'Hashes must differ when salts differ');
        System.assertEquals(PasswordHasher.CURRENT_VERSION, r1.hashVersion);

        System.Test.startTest();
        System.assert(PasswordHasher.verifyPassword(passphrase, r1.hashHex, r1.saltBase64, r1.hashVersion));
        System.assert(!PasswordHasher.verifyPassword(passphrase + 'x', r1.hashHex, r1.saltBase64, r1.hashVersion));
        System.Test.stopTest();

        System.assert(!PasswordHasher.verifyPassword(passphrase, r1.hashHex, r1.saltBase64, 'UNKNOWN_V0'));
    }

    @IsTest
    static void testLegacyShortPasswordCompatibility() {
        // Legacy shorter passwords can still be hashed (migration) and verified
        PasswordHasher.HashResult legacyRes = PasswordHasher.hashPassword('Abc@12');
        System.assert(
            PasswordHasher.verifyPassword('Abc@12', legacyRes.hashHex, legacyRes.saltBase64, legacyRes.hashVersion)
        );
    }

    @IsTest
    static void testNewPasswordPolicyBounds() {
        PasswordHasher.validateNewPasswordPolicy('123456789012345'); // exact 15
        PasswordHasher.validateNewPasswordPolicy('a'.repeat(128)); // exact 128

        Boolean tooShortFailed = false;
        try {
            PasswordHasher.validateNewPasswordPolicy('12345678901234'); // 14
        } catch (PasswordHasher.PasswordPolicyException ex) {
            tooShortFailed = true;
        }
        System.assert(tooShortFailed, 'Passwords under 15 chars must fail');

        Boolean tooLongFailed = false;
        try {
            PasswordHasher.validateNewPasswordPolicy('a'.repeat(129));
        } catch (PasswordHasher.PasswordPolicyException ex) {
            tooLongFailed = true;
        }
        System.assert(tooLongFailed, 'Passwords over 128 chars must fail');
    }

    @IsTest
    static void testConstantTimeEquals() {
        System.assert(PasswordHasher.constantTimeEquals('abcdef', 'abcdef'));
        System.assert(!PasswordHasher.constantTimeEquals('abcdef', 'abcdeg'));
        System.assert(!PasswordHasher.constantTimeEquals('abcdef', 'abcde'));
        System.assert(!PasswordHasher.constantTimeEquals(null, 'abcdef'));
    }
}
