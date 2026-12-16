import { createElement } from '@lwc/engine-dom';
import Login from 'c/login';
import loginApex from '@salesforce/apex/AuthController.login';
import registerEmployee from '@salesforce/apex/AuthController.registerEmployee';

jest.mock('@salesforce/apex/AuthController.login', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/AuthController.registerEmployee', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = async () => {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
};

describe('c-login', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        jest.clearAllMocks();
    });

    it('rejects empty login submission without calling Apex', async () => {
        const element = createElement('c-login', { is: Login });
        document.body.appendChild(element);

        const form = element.shadowRoot.querySelector('form');
        form.dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flushPromises();

        expect(loginApex).not.toHaveBeenCalled();
        const banner = element.shadowRoot.querySelector('.error-banner');
        expect(banner.textContent).toContain('Please enter your email and password.');
    });

    it('stores sessionToken and dispatches authenticated event on successful login', async () => {
        loginApex.mockResolvedValue({
            success: true,
            sessionToken: 'opaque-token-123',
            portalType: 'employee',
            employee: { id: 'a001', email: 'jane@astreait.com', isAdmin: false }
        });

        const element = createElement('c-login', { is: Login });
        const authHandler = jest.fn();
        element.addEventListener('authenticated', authHandler);
        document.body.appendChild(element);

        const emailInput = element.shadowRoot.querySelector('input[name="email"]');
        emailInput.value = 'Jane@Astreait.Com';
        emailInput.dispatchEvent(new CustomEvent('input'));

        const passInput = element.shadowRoot.querySelector('input[name="password"]');
        passInput.value = 'valid passphrase for login';
        passInput.dispatchEvent(new CustomEvent('input'));

        element.shadowRoot.querySelector('form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flushPromises();

        expect(loginApex).toHaveBeenCalledWith({
            email: 'jane@astreait.com',
            password: 'valid passphrase for login'
        });
        expect(sessionStorage.getItem('tsSessionToken')).toBe('opaque-token-123');
        expect(authHandler).toHaveBeenCalledTimes(1);
        expect(authHandler.mock.calls[0][0].detail.portalType).toBe('employee');
    });

    it('enforces @astreait.com domain and 15-128 char password on signup', async () => {
        const element = createElement('c-login', { is: Login });
        document.body.appendChild(element);

        const tabs = element.shadowRoot.querySelectorAll('.mode-tab');
        tabs[1].click();
        await flushPromises();

        const firstNameInput = element.shadowRoot.querySelector('input[placeholder="First name"]');
        const lastNameInput = element.shadowRoot.querySelector('input[placeholder="Last name"]');
        const emailInput = element.shadowRoot.querySelector('input[type="email"]');
        const pwdInput = element.shadowRoot.querySelector('input[placeholder="At least 15 characters"]');
        const confirmInput = element.shadowRoot.querySelector('input[placeholder="Confirm your password"]');

        firstNameInput.value = 'Jane';
        firstNameInput.dispatchEvent(new CustomEvent('input'));
        lastNameInput.value = 'Doe';
        lastNameInput.dispatchEvent(new CustomEvent('input'));
        emailInput.value = 'jane@gmail.com';
        emailInput.dispatchEvent(new CustomEvent('input'));
        pwdInput.value = 'long valid passphrase 12345';
        pwdInput.dispatchEvent(new CustomEvent('input'));
        confirmInput.value = 'long valid passphrase 12345';
        confirmInput.dispatchEvent(new CustomEvent('input'));

        element.shadowRoot.querySelector('form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flushPromises();

        expect(registerEmployee).not.toHaveBeenCalled();
        expect(element.shadowRoot.querySelector('.error-banner').textContent).toContain('@astreait.com');

        emailInput.value = 'jane@astreait.com';
        emailInput.dispatchEvent(new CustomEvent('input'));
        pwdInput.value = 'short';
        pwdInput.dispatchEvent(new CustomEvent('input'));
        confirmInput.value = 'short';
        confirmInput.dispatchEvent(new CustomEvent('input'));

        element.shadowRoot.querySelector('form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flushPromises();

        expect(registerEmployee).not.toHaveBeenCalled();
        expect(element.shadowRoot.querySelector('.error-banner').textContent).toContain('15 and 128');
    });

    it('prevents duplicate login submissions while request is in flight', async () => {
        let resolveLogin;
        loginApex.mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolveLogin = resolve;
                })
        );

        const element = createElement('c-login', { is: Login });
        document.body.appendChild(element);

        const emailInput = element.shadowRoot.querySelector('input[name="email"]');
        emailInput.value = 'jane@astreait.com';
        emailInput.dispatchEvent(new CustomEvent('input'));

        const pwdInput = element.shadowRoot.querySelector('input[name="password"]');
        pwdInput.value = 'valid passphrase for login';
        pwdInput.dispatchEvent(new CustomEvent('input'));

        const form = element.shadowRoot.querySelector('form');
        form.dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        form.dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flushPromises();

        expect(loginApex).toHaveBeenCalledTimes(1);

        resolveLogin({ success: false, message: 'Invalid email or password.' });
        await flushPromises();

        expect(element.shadowRoot.querySelector('.error-banner').textContent).toBe('Invalid email or password.');
    });

    it('dispatches navigation events for Forgot Password and Activate Account', async () => {
        const element = createElement('c-login', { is: Login });
        const navHandler = jest.fn();
        element.addEventListener('navigate', navHandler);
        document.body.appendChild(element);

        const links = element.shadowRoot.querySelectorAll('.forgot-password a');
        links[0].click();
        links[1].click();
        await flushPromises();

        expect(navHandler).toHaveBeenCalledTimes(2);
        expect(navHandler.mock.calls[0][0].detail).toBe('forgetPassword');
        expect(navHandler.mock.calls[1][0].detail).toBe('activateAccount');
    });
});
