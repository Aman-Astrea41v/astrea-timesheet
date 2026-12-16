import { LightningElement, api, wire } from 'lwc';
import { MessageContext } from 'lightning/messageService';
import validateResetToken from '@salesforce/apex/AuthController.validateResetToken';
import completePasswordReset from '@salesforce/apex/AuthController.completePasswordReset';
import { showAlert } from 'c/utils';

export default class NewPassword extends LightningElement {
    @api resetToken;

    password = '';
    conPassword = '';
    error = '';
    isValidating = true;
    isTokenValid = false;
    isSubmitting = false;

    @wire(MessageContext)
    messageContext;

    async connectedCallback() {
        await this.verifyLink();
    }

    async verifyLink() {
        if (!this.resetToken) {
            this.isValidating = false;
            this.isTokenValid = false;
            this.error = 'Missing or invalid password reset link.';
            return;
        }

        try {
            const res = await validateResetToken({ resetToken: this.resetToken });
            this.isTokenValid = Boolean(res && res.success);
            if (!this.isTokenValid) {
                this.error = res?.message || 'Invalid or expired password reset link.';
            }
        } catch (err) {
            this.isTokenValid = false;
            this.error = err?.body?.message || 'Invalid or expired password reset link.';
        } finally {
            this.isValidating = false;
        }
    }

    handlePasswordChange(event) {
        this.password = event.target.value;
        this.error = '';
    }

    handleConPasswordChange(event) {
        this.conPassword = event.target.value;
        this.error = '';
    }

    async resetPassword(event) {
        event.preventDefault();
        if (this.isSubmitting || !this.isTokenValid) {
            return;
        }
        if (!this.password || this.password.length < 15 || this.password.length > 128) {
            this.error = 'Password must be between 15 and 128 characters.';
            showAlert(this, 'Error', this.error, 'error');
            return;
        }
        if (this.password !== this.conPassword) {
            this.error = 'Passwords do not match.';
            showAlert(this, 'Error', this.error, 'error');
            return;
        }

        this.isSubmitting = true;
        this.error = '';
        try {
            const res = await completePasswordReset({
                resetToken: this.resetToken,
                newPassword: this.password
            });
            if (res && res.success) {
                this.password = '';
                this.conPassword = '';
                showAlert(this, 'Success', res.message, 'success');
                this.dispatchEvent(new CustomEvent('navigate', { detail: 'login' }));
            } else {
                this.error = res?.message || 'Error resetting password.';
                showAlert(this, 'Error', this.error, 'error');
            }
        } catch (err) {
            this.error = err?.body?.message || 'Error resetting password.';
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
