public without sharing class AuthController {
    @AuraEnabled
    public static AuthService.LoginResponse login(String email, String password) {
        return AuthService.login(email, password);
    }

    @AuraEnabled
    public static AuthService.ActionResult registerEmployee(
        String firstName,
        String lastName,
        String email,
        String password
    ) {
        return AuthService.registerEmployee(firstName, lastName, email, password);
    }

    @AuraEnabled
    public static AuthService.SessionResponse validateSession(String sessionToken) {
        return AuthService.validateSession(sessionToken);
    }

    @AuraEnabled
    public static Boolean logout(String sessionToken) {
        return AuthService.logout(sessionToken);
    }

    @AuraEnabled
    public static AuthService.ActionResult activateAccount(
        String email,
        String activationCode,
        String newPassword
    ) {
        return AuthService.activateAccount(email, activationCode, newPassword);
    }

    @AuraEnabled
    public static AuthService.ActionResult requestPasswordReset(String email) {
        return AuthService.requestPasswordReset(email);
    }

    @AuraEnabled
    public static AuthService.ActionResult validateResetToken(String resetToken) {
        return AuthService.validateResetToken(resetToken);
    }

    @AuraEnabled
    public static AuthService.ActionResult completePasswordReset(String resetToken, String newPassword) {
        return AuthService.completePasswordReset(resetToken, newPassword);
    }

    @AuraEnabled
    public static AuthService.ActionResult changeOwnPassword(
        String sessionToken,
        String currentPassword,
        String newPassword
    ) {
        return AuthService.changeOwnPassword(sessionToken, currentPassword, newPassword);
    }
}
