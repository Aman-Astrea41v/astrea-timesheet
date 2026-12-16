import { createElement } from '@lwc/engine-dom';
import NewPassword from 'c/newPassword';
import validateResetToken from '@salesforce/apex/AuthController.validateResetToken';
import completePasswordReset from '@salesforce/apex/AuthController.completePasswordReset';

jest.mock('@salesforce/apex/AuthController.validateResetToken', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/AuthController.completePasswordReset', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = async () => {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
};

describe('c-new-password', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        jest.clearAllMocks();
    });

    it('shows error when reset link token is invalid', async () => {
        validateResetToken.mockResolvedValue({
            success: false,
            message: 'Invalid or expired password reset link.'
        });

        const element = createElement('c-new-password', { is: NewPassword });
        element.resetToken = 'bad-token';
        document.body.appendChild(element);
        await flushPromises();

        expect(validateResetToken).toHaveBeenCalledWith({ resetToken: 'bad-token' });
        expect(element.shadowRoot.querySelector('form')).toBeNull();
        expect(element.shadowRoot.querySelector('.error-message').textContent).toContain('Invalid or expired');
    });

    it('validates password policy and completes reset on valid submission', async () => {
        validateResetToken.mockResolvedValue({ success: true, message: 'OK' });
        completePasswordReset.mockResolvedValue({
            success: true,
            message: 'Password updated successfully.'
        });

        const element = createElement('c-new-password', { is: NewPassword });
        element.resetToken = 'valid-token-xyz';
        const navHandler = jest.fn();
        element.addEventListener('navigate', navHandler);
        document.body.appendChild(element);
        await flushPromises();

        const form = element.shadowRoot.querySelector('form');
        expect(form).not.toBeNull();

        const pwdInput = element.shadowRoot.querySelector('input[name="newPassword"]');
        const confirmInput = element.shadowRoot.querySelector('input[name="confirmPassword"]');
        pwdInput.value = 'new valid passphrase over fifteen';
        pwdInput.dispatchEvent(new CustomEvent('input'));
        confirmInput.value = 'new valid passphrase over fifteen';
        confirmInput.dispatchEvent(new CustomEvent('input'));

        form.dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flushPromises();

        expect(completePasswordReset).toHaveBeenCalledWith({
            resetToken: 'valid-token-xyz',
            newPassword: 'new valid passphrase over fifteen'
        });
        expect(navHandler).toHaveBeenCalledTimes(1);
        expect(navHandler.mock.calls[0][0].detail).toBe('login');
    });
});
