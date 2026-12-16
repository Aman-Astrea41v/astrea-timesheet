import { createElement } from '@lwc/engine-dom';
import Main from 'c/main';
import validateSession from '@salesforce/apex/AuthController.validateSession';
import logoutApex from '@salesforce/apex/AuthController.logout';

jest.mock(
    '@salesforce/apex/AuthController.validateSession',
    () => ({ default: jest.fn() }),
    { virtual: true }
);
jest.mock(
    '@salesforce/apex/AuthController.logout',
    () => ({ default: jest.fn() }),
    { virtual: true }
);

const flushPromises = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
};

describe('c-main', () => {
    beforeEach(() => {
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1280 });
        Object.defineProperty(window.screen, 'width', { writable: true, configurable: true, value: 1280 });
    });

    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        window.history.replaceState({}, '', '/');
        jest.clearAllMocks();
    });

    it('renders login when no sessionToken exists in sessionStorage', async () => {
        const element = createElement('c-main', { is: Main });
        document.body.appendChild(element);
        await flushPromises();

        expect(validateSession).not.toHaveBeenCalled();
        expect(element.shadowRoot.querySelector('c-login')).not.toBeNull();
    });

    it('clears invalid stored token and returns to login when validateSession fails', async () => {
        sessionStorage.setItem('tsSessionToken', 'expired-token');
        validateSession.mockResolvedValue({ valid: false });

        const element = createElement('c-main', { is: Main });
        document.body.appendChild(element);
        await flushPromises();

        expect(validateSession).toHaveBeenCalledWith({ sessionToken: 'expired-token' });
        expect(sessionStorage.getItem('tsSessionToken')).toBeNull();
        expect(element.shadowRoot.querySelector('c-login')).not.toBeNull();
    });

    it('routes Admin session to adminNotice without rendering c-home-page', async () => {
        sessionStorage.setItem('tsSessionToken', 'admin-token');
        validateSession.mockResolvedValue({
            valid: true,
            portalType: 'admin',
            employee: {
                id: 'a00ADMIN',
                name: 'System Admin',
                email: 'admin@astreait.com',
                isAdmin: true
            }
        });
        logoutApex.mockResolvedValue(true);

        const element = createElement('c-main', { is: Main });
        document.body.appendChild(element);
        await flushPromises();

        expect(element.shadowRoot.querySelector('c-portal-shell')).toBeNull();
        expect(element.shadowRoot.textContent).toContain('Admin Session Authenticated');
    });

    it('routes authenticated Employee session to c-portal-shell', async () => {
        sessionStorage.setItem('tsSessionToken', 'emp-token-1');
        validateSession.mockResolvedValue({
            valid: true,
            portalType: 'employee',
            employee: {
                id: 'a00EMP',
                firstName: 'Alice',
                lastName: 'Ray',
                email: 'alice@astreait.com',
                role: 'Employee',
                isAdmin: false
            }
        });

        const element = createElement('c-main', { is: Main });
        document.body.appendChild(element);
        await flushPromises();

        const shell = element.shadowRoot.querySelector('c-portal-shell');
        expect(shell).not.toBeNull();
        expect(shell.portalType).toBe('employee');
    });

    it('extracts resetPassword token from URL and strips query string via replaceState', async () => {
        window.history.replaceState({}, '', '/?action=resetPassword&token=secretResetToken123');
        const replaceSpy = jest.spyOn(window.history, 'replaceState');

        const element = createElement('c-main', { is: Main });
        document.body.appendChild(element);
        await flushPromises();

        const newPassEl = element.shadowRoot.querySelector('c-new-password');
        expect(newPassEl).not.toBeNull();
        expect(newPassEl.resetToken).toBe('secretResetToken123');
        expect(replaceSpy).toHaveBeenCalled();
        expect(window.location.search).toBe('');
        replaceSpy.mockRestore();
    });
});
