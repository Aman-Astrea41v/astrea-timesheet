import { createElement } from '@lwc/engine-dom';
import ActivateAccount from 'c/activateAccount';
import activateAccount from '@salesforce/apex/AuthController.activateAccount';

jest.mock('@salesforce/apex/AuthController.activateAccount', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = async () => {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
};

describe('c-activate-account', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        jest.clearAllMocks();
    });

    it('validates activation inputs locally before calling Apex', async () => {
        const element = createElement('c-activate-account', { is: ActivateAccount });
        document.body.appendChild(element);

        const emailInput = element.shadowRoot.querySelector('input[type="email"]');
        emailInput.value = 'user@outside.com';
        emailInput.dispatchEvent(new CustomEvent('input'));
        element.shadowRoot.querySelector('form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flushPromises();

        expect(activateAccount).not.toHaveBeenCalled();
        expect(element.shadowRoot.querySelector('.error-banner').textContent).toContain('@astreait.com');
    });

    it('calls activateAccount and navigates to login when activation succeeds', async () => {
        activateAccount.mockResolvedValue({
            success: true,
            message: 'Account activated successfully.'
        });

        const element = createElement('c-activate-account', { is: ActivateAccount });
        const navHandler = jest.fn();
        element.addEventListener('navigate', navHandler);
        document.body.appendChild(element);

        const emailInput = element.shadowRoot.querySelector('input[type="email"]');
        const codeInput = element.shadowRoot.querySelector('input[placeholder="Enter activation code"]');
        const pwdInput = element.shadowRoot.querySelector('input[placeholder="Enter passphrase or password"]');
        const confirmInput = element.shadowRoot.querySelector('input[placeholder="Confirm password"]');

        emailInput.value = 'NewUser@astreait.com';
        emailInput.dispatchEvent(new CustomEvent('input'));
        codeInput.value = 'ACT-CODE-123';
        codeInput.dispatchEvent(new CustomEvent('input'));
        pwdInput.value = 'my strong fifteen plus char password';
        pwdInput.dispatchEvent(new CustomEvent('input'));
        confirmInput.value = 'my strong fifteen plus char password';
        confirmInput.dispatchEvent(new CustomEvent('input'));

        element.shadowRoot.querySelector('form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flushPromises();

        expect(activateAccount).toHaveBeenCalledWith({
            email: 'newuser@astreait.com',
            activationCode: 'ACT-CODE-123',
            newPassword: 'my strong fifteen plus char password'
        });
        expect(navHandler).toHaveBeenCalledTimes(1);
        expect(navHandler.mock.calls[0][0].detail).toBe('login');
    });
});
