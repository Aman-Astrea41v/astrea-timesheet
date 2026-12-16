import { LightningElement, wire } from 'lwc';
import loginApex from '@salesforce/apex/AuthController.login';
import registerEmployee from '@salesforce/apex/AuthController.registerEmployee';
import { showAlert, setSessionToken } from 'c/utils';
import astreaLogo from '@salesforce/resourceUrl/astreaLogo';
import { MessageContext } from 'lightning/messageService';

const COMPANY_EMAIL_REGEX = /^[a-z0-9._%+-]+@astreait\.com$/;

export default class Login extends LightningElement {
    email = '';
    password = '';
    isPassword = true;
    astreaLogo;

    isSignupMode = false;
    firstName = '';
    lastName = '';
    signupEmail = '';
    signupPassword = '';
    confirmPassword = '';

    isSubmitting = false;
    errorMessage = '';

    @wire(MessageContext)
    messageContext;

    connectedCallback() {
        this.astreaLogo = astreaLogo;
    }

    get passwordInputType() {
        return this.isPassword ? 'password' : 'text';
    }

    get signInTabClass() {
        return !this.isSignupMode ? 'mode-tab active' : 'mode-tab';
    }

    get signUpTabClass() {
        return this.isSignupMode ? 'mode-tab active' : 'mode-tab';
    }

    switchToSignIn() {
        this.isSignupMode = false;
        this.errorMessage = '';
    }

    switchToSignUp() {
        this.isSignupMode = true;
        this.errorMessage = '';
    }

    setEmail(event) {
        this.email = event.target.value;
        this.errorMessage = '';
    }

    setPassword(event) {
        this.password = event.target.value;
        this.errorMessage = '';
    }

    setFirstName(event) {
        this.firstName = event.target.value;
        this.errorMessage = '';
    }

    setLastName(event) {
        this.lastName = event.target.value;
        this.errorMessage = '';
    }

    setSignupEmail(event) {
        this.signupEmail = event.target.value;
        this.errorMessage = '';
    }

    setSignupPassword(event) {
        this.signupPassword = event.target.value;
        this.errorMessage = '';
    }

    setConfirmPassword(event) {
        this.confirmPassword = event.target.value;
        this.errorMessage = '';
    }

    togglePassword() {
        this.isPassword = !this.isPassword;
    }

    navigateToForgetPassword(event) {
        event.preventDefault();
        this.dispatchEvent(new CustomEvent('navigate', { detail: 'forgetPassword' }));
    }

    navigateToActivate(event) {
        event.preventDefault();
        this.dispatchEvent(new CustomEvent('navigate', { detail: 'activateAccount' }));
    }

    async login(event) {
        event.preventDefault();
        if (this.isSubmitting) {
            return;
        }

        const normalizedEmail = (this.email || '').trim().toLowerCase();
        if (!normalizedEmail || !this.password) {
            this.errorMessage = 'Please enter your email and password.';
            return;
        }

        this.isSubmitting = true;
        this.errorMessage = '';
        try {
            const res = await loginApex({ email: normalizedEmail, password: this.password });
            if (res && res.success && res.sessionToken) {
                setSessionToken(res.sessionToken);
                this.password = '';
                showAlert(this, 'Success', 'Login successful', 'success');
                this.dispatchEvent(
                    new CustomEvent('authenticated', {
                        detail: {
                            employee: res.employee,
                            portalType: res.portalType
                        }
                    })
                );
            } else {
                this.errorMessage = res?.message || 'Unable to sign in.';
                showAlert(this, 'Error', this.errorMessage, 'error');
            }
        } catch (err) {
            this.errorMessage = err?.body?.message || 'Something went wrong during sign in.';
            showAlert(this, 'Error', this.errorMessage, 'error');
        } finally {
            this.isSubmitting = false;
        }
    }

    async signup(event) {
        event.preventDefault();
        if (this.isSubmitting) {
            return;
        }

        const cleanFirst = (this.firstName || '').trim();
        const cleanLast = (this.lastName || '').trim();
        const normalizedEmail = (this.signupEmail || '').trim().toLowerCase();

        if (!cleanFirst || !cleanLast) {
            this.errorMessage = 'First name and last name are required.';
            return;
        }
        if (!COMPANY_EMAIL_REGEX.test(normalizedEmail)) {
            this.errorMessage = 'Only @astreait.com email addresses are permitted to register.';
            return;
        }
        if (!this.signupPassword || this.signupPassword.length < 15 || this.signupPassword.length > 128) {
            this.errorMessage = 'Password must be between 15 and 128 characters.';
            return;
        }
        if (this.signupPassword !== this.confirmPassword) {
            this.errorMessage = 'Passwords do not match.';
            return;
        }

        this.isSubmitting = true;
        this.errorMessage = '';
        try {
            const res = await registerEmployee({
                firstName: cleanFirst,
                lastName: cleanLast,
                email: normalizedEmail,
                password: this.signupPassword
            });
            if (res && res.success) {
                showAlert(this, 'Registration Submitted', res.message, 'success');
                this.firstName = '';
                this.lastName = '';
                this.signupEmail = '';
                this.signupPassword = '';
                this.confirmPassword = '';
                this.isSignupMode = false;
            } else {
                this.errorMessage = res?.message || 'Registration failed.';
                showAlert(this, 'Error', this.errorMessage, 'error');
            }
        } catch (err) {
            this.errorMessage = err?.body?.message || 'Unable to submit registration.';
            showAlert(this, 'Error', this.errorMessage, 'error');
        } finally {
            this.isSubmitting = false;
        }
    }
}
