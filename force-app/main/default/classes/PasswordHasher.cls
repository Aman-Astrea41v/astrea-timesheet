public without sharing class PasswordHasher {
    public static final String CURRENT_VERSION = 'PBKDF2_SHA256_V1';
    public static final Integer CURRENT_ITERATIONS = 10000;
    public static final Integer MIN_NEW_PASSWORD_LENGTH = 15;
    public static final Integer MAX_NEW_PASSWORD_LENGTH = 128;

    private static final String HEX_DIGITS = '0123456789abcdef';

    public class HashResult {
        public String hashHex;
        public String saltBase64;
        public String hashVersion;
    }

    public class PasswordPolicyException extends Exception {}

    public static void validateNewPasswordPolicy(String password) {
        if (String.isEmpty(password) || password.length() < MIN_NEW_PASSWORD_LENGTH) {
            throw new PasswordPolicyException(
                'Password must be at least ' + MIN_NEW_PASSWORD_LENGTH + ' characters long.'
            );
        }
        if (password.length() > MAX_NEW_PASSWORD_LENGTH) {
            throw new PasswordPolicyException(
                'Password must not exceed ' + MAX_NEW_PASSWORD_LENGTH + ' characters.'
            );
        }
    }

    public static String generateSaltBase64() {
        return EncodingUtil.base64Encode(Crypto.generateAesKey(128));
    }

    public static String generateSecureTokenHex() {
        return EncodingUtil.convertToHex(Crypto.generateAesKey(256));
    }

    public static String generateActivationCode() {
        // 128-bit CSPRNG credential rendered as 32 lowercase hex characters
        return EncodingUtil.convertToHex(Crypto.generateAesKey(128));
    }

    public static String sha256Hex(String input) {
        if (input == null) {
            return null;
        }
        return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(input)));
    }

    public static HashResult hashPassword(String password) {
        if (String.isEmpty(password)) {
            throw new PasswordPolicyException('Password cannot be empty.');
        }
        String saltBase64 = generateSaltBase64();
        Blob saltBlob = EncodingUtil.base64Decode(saltBase64);
        HashResult res = new HashResult();
        res.saltBase64 = saltBase64;
        res.hashVersion = CURRENT_VERSION;
        res.hashHex = derivePbkdf2HmacSha256Hex(password, saltBlob, CURRENT_ITERATIONS);
        return res;
    }

    public static Boolean verifyPassword(
        String candidatePassword,
        String storedHashHex,
        String storedSaltBase64,
        String hashVersion
    ) {
        if (
            String.isEmpty(candidatePassword) ||
            String.isBlank(storedHashHex) ||
            String.isBlank(storedSaltBase64) ||
            String.isBlank(hashVersion)
        ) {
            return false;
        }
        Integer iterations = resolveIterations(hashVersion);
        if (iterations == null) {
            return false;
        }
        Blob saltBlob = EncodingUtil.base64Decode(storedSaltBase64);
        String computedHex = derivePbkdf2HmacSha256Hex(candidatePassword, saltBlob, iterations);
        return constantTimeEquals(computedHex, storedHashHex);
    }

    public static Integer resolveIterations(String hashVersion) {
        if (hashVersion == CURRENT_VERSION) {
            return CURRENT_ITERATIONS;
        }
        return null;
    }

    public static String derivePbkdf2HmacSha256Hex(String password, Blob saltBlob, Integer iterations) {
        if (password == null || saltBlob == null || iterations == null || iterations < 1) {
            throw new PasswordPolicyException('Invalid PBKDF2 derivation parameters.');
        }
        Blob pwdBlob = Blob.valueOf(password);
        String saltBlockHex = EncodingUtil.convertToHex(saltBlob) + '00000001';
        Blob u = Crypto.generateMac('hmacSHA256', EncodingUtil.convertFromHex(saltBlockHex), pwdBlob);
        String h1 = EncodingUtil.convertToHex(u);

        List<Integer> acc = new List<Integer>();
        for (Integer k = 0; k < 64; k++) {
            Integer ch = h1.charAt(k);
            acc.add((ch <= 57) ? (ch - 48) : (ch - 87));
        }

        for (Integer i = 2; i <= iterations; i++) {
            u = Crypto.generateMac('hmacSHA256', u, pwdBlob);
            String h = EncodingUtil.convertToHex(u);
            for (Integer k = 0; k < 64; k++) {
                Integer ch = h.charAt(k);
                acc[k] = acc[k] ^ ((ch <= 57) ? (ch - 48) : (ch - 87));
            }
        }

        List<String> hexChars = new List<String>();
        for (Integer k = 0; k < 64; k++) {
            Integer idx = acc[k];
            hexChars.add(HEX_DIGITS.substring(idx, idx + 1));
        }
        return String.join(hexChars, '');
    }

    public static Boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null) {
            return false;
        }
        Integer lenA = a.length();
        Integer lenB = b.length();
        Integer diff = lenA ^ lenB;
        Integer maxLen = Math.max(lenA, lenB);
        for (Integer i = 0; i < maxLen; i++) {
            Integer ca = (i < lenA) ? a.charAt(i) : 0;
            Integer cb = (i < lenB) ? b.charAt(i) : 0;
            diff = diff | (ca ^ cb);
        }
        return diff == 0;
    }
}
