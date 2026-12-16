import { LightningElement, wire } from 'lwc';
import { MessageContext } from 'lightning/messageService';
import activateAccount from '@salesforce/apex/AuthController.activateAccount';
import { showAlert } from 'c/utils';

const COMPANY_EMAIL_REGEX = /^[a-z0-9._%+-]+@astreait\.com$/;

export default class ActivateAccount extends LightningElement {
    email = '';
    activationCode = '';
    newPassword = '';
    confirmPassword = '';
    errorMessage = '';
    isSubmitting = false;

    @wire(MessageContext)
    messageContext;

    handleEmailChange(event) {
        this.email = event.target.value;
        this.errorMessage = '';
    }

    handleCodeChange(event) {
        this.activationCode = event.target.value;
        this.errorMessage = '';
    }

    handlePasswordChange(event) {
        this.newPassword = event.target.value;
        this.errorMessage = '';
    }

    handleConfirmChange(event) {
        this.confirmPassword = event.target.value;
        this.errorMessage = '';
    }

    async handleActivate(event) {
        event.preventDefault();
        if (this.isSubmitting) {
            return;
        }

        const normalizedEmail = (this.email || '').trim().toLowerCase();
        if (!COMPANY_EMAIL_REGEX.test(normalizedEmail)) {
            this.errorMessage = 'Please enter a valid @astreait.com email address.';
            return;
        }
        if (!this.activationCode || !this.activationCode.trim()) {
            this.errorMessage = 'One-time activation code is required.';
            return;
        }
        if (!this.newPassword || this.newPassword.length < 15 || this.newPassword.length > 128) {
            this.errorMessage = 'Password must be between 15 and 128 characters.';
            return;
        }
        if (this.newPassword !== this.confirmPassword) {
            this.errorMessage = 'Passwords do not match.';
            return;
        }

        this.isSubmitting = true;
        this.errorMessage = '';
        try {
            const res = await activateAccount({
                email: normalizedEmail,
                activationCode: this.activationCode.trim(),
                newPassword: this.newPassword
            });
            if (res && res.success) {
                showAlert(this, 'Success', res.message, 'success');
                this.newPassword = '';
                this.confirmPassword = '';
                this.activationCode = '';
                this.dispatchEvent(new CustomEvent('navigate', { detail: 'login' }));
            } else {
                this.errorMessage = res?.message || 'Unable to activate account.';
                showAlert(this, 'Error', this.errorMessage, 'error');
            }
        } catch (err) {
            this.errorMessage = err?.body?.message || 'Unable to activate account.';
            showAlert(this, 'Error', this.errorMessage, 'error');
        } finally {
            this.isSubmitting = false;
        }
    }

    gotoLogin(event) {
        event.preventDefault();
        this.dispatchEvent(new CustomEvent('navigate', { detail: 'login' }));
    }
}
