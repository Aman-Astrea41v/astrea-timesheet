import { LightningElement, wire } from 'lwc';
import { MessageContext } from 'lightning/messageService';
import requestPasswordReset from '@salesforce/apex/AuthController.requestPasswordReset';
import { showAlert } from 'c/utils';

const COMPANY_EMAIL_REGEX = /^[a-z0-9._%+-]+@astreait\.com$/;

export default class VerifyEmail extends LightningElement {
    email = '';
    error = '';
    isValidEmail = false;
    isSubmitting = false;
    requestSubmitted = false;
    confirmationMessage = '';

    @wire(MessageContext)
    messageContext;

    get isSendDisabled() {
        return !this.isValidEmail || this.isSubmitting;
    }

    handleEmailChange(event) {
        this.email = (event.target.value || '').trim().toLowerCase();
        if (!COMPANY_EMAIL_REGEX.test(this.email)) {
            this.error = 'Enter a valid @astreait.com email address.';
            this.isValidEmail = false;
        } else {
            this.error = '';
            this.isValidEmail = true;
        }
    }

    async sendResetLink() {
        if (this.isSendDisabled) {
            return;
        }
        this.isSubmitting = true;
        try {
            const res = await requestPasswordReset({ email: this.email });
            if (res && res.success) {
                this.requestSubmitted = true;
                this.confirmationMessage = res.message;
                showAlert(this, 'Reset Link Requested', res.message, 'info');
            } else {
                this.error = res?.message || 'Unable to process request.';
                showAlert(this, 'Error', this.error, 'error');
            }
        } catch (err) {
            this.error = err?.body?.message || 'Unable to process request.';
            showAlert(this, 'Error', this.error, 'error');
        } finally {
            this.isSubmitting = false;
        }
    }

    gotoLogin(event) {
        event.preventDefault();
        this.dispatchEvent(new CustomEvent('navigate', { detail: 'login' }));
    }
}
