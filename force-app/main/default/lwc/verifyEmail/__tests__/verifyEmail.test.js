import { createElement } from '@lwc/engine-dom';
import VerifyEmail from 'c/verifyEmail';
import requestPasswordReset from '@salesforce/apex/AuthController.requestPasswordReset';

jest.mock('@salesforce/apex/AuthController.requestPasswordReset', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = async () => {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
};

describe('c-verify-email', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        jest.clearAllMocks();
    });

    it('disables button for non-astreait.com email and submits generic confirmation for valid domain', async () => {
        requestPasswordReset.mockResolvedValue({
            success: true,
            message: 'If an eligible account exists for this address, a password reset link has been sent.'
        });

        const element = createElement('c-verify-email', { is: VerifyEmail });
        document.body.appendChild(element);

        const emailInput = element.shadowRoot.querySelector('input[type="email"]');
        emailInput.value = 'user@gmail.com';
        emailInput.dispatchEvent(new CustomEvent('input'));
        await flushPromises();

        expect(element.shadowRoot.querySelector('button[type="button"]').disabled).toBe(true);

        emailInput.value = 'Employee@Astreait.com';
        emailInput.dispatchEvent(new CustomEvent('input'));
        await flushPromises();

        const btn = element.shadowRoot.querySelector('button[type="button"]');
        expect(btn.disabled).toBe(false);
        btn.click();
        await flushPromises();

        expect(requestPasswordReset).toHaveBeenCalledWith({ email: 'employee@astreait.com' });
        const confirmation = element.shadowRoot.querySelector('.email-display');
        expect(confirmation.textContent).toContain('If an eligible account exists');
    });
});
