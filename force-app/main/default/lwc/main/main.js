import { LightningElement, track, wire } from 'lwc';
import { subscribe, unsubscribe, MessageContext } from 'lightning/messageService';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';
import validateSession from '@salesforce/apex/AuthController.validateSession';
import logoutApex from '@salesforce/apex/AuthController.logout';
import { getSessionToken, clearSessionState, showAlert } from 'c/utils';

export default class Main extends LightningElement {
    @track width = window.innerWidth;
    @track isMobile = this.isMobileDevice();
    @track currentPage = 'login';
    @track isBootstrapping = false;
    @track employeeContext = null;
    resetToken = null;

    subscription;
    boundUpdateWidth;

    @wire(MessageContext)
    messageContext;

    async connectedCallback() {
        if (!this.subscription) {
            this.subscription = subscribe(
                this.messageContext,
                MY_CHANNEL,
                (message) => this.handleMessage(message)
            );
        }

        this.boundUpdateWidth = this.updateWidth.bind(this);
        window.addEventListener('resize', this.boundUpdateWidth);

        this.isMobile = this.isMobileDevice();
        if (this.isMobile) {
            this.currentPage = 'noAccess';
            return;
        }

        await this.bootstrapApplication();
    }

    disconnectedCallback() {
        window.removeEventListener('resize', this.boundUpdateWidth);
        if (this.subscription) {
            unsubscribe(this.subscription);
            this.subscription = null;
        }
    }

    async bootstrapApplication() {
        const params = new URLSearchParams(window.location.search);
        const action = params.get('action');
        const tokenParam = params.get('token');

        if (action === 'resetPassword' && tokenParam) {
            // Strip sensitive reset credential from browser URL immediately
            this.resetToken = tokenParam;
            if (window.history && window.history.replaceState) {
                window.history.replaceState({}, document.title, window.location.pathname);
            }
            this.currentPage = 'newPassword';
            return;
        }

        const sessionToken = getSessionToken();
        if (!sessionToken) {
            clearSessionState();
            this.currentPage = 'login';
            return;
        }

        this.isBootstrapping = true;
        try {
            const res = await validateSession({ sessionToken });
            if (res && res.valid && res.employee) {
                this.employeeContext = res.employee;
                this.currentPage = res.portalType === 'admin' ? 'adminNotice' : 'home';
            } else {
                clearSessionState();
                this.employeeContext = null;
                this.currentPage = 'login';
                showAlert(this, 'Session Expired', 'Please sign in again.', 'warning');
            }
        } catch (err) {
            clearSessionState();
            this.employeeContext = null;
            this.currentPage = 'login';
            showAlert(this, 'Session Expired', 'Please sign in again.', 'warning');
        } finally {
            this.isBootstrapping = false;
        }
    }

    isMobileDevice() {
        return (
            /Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
                navigator.userAgent
            ) ||
            (navigator.maxTouchPoints && navigator.maxTouchPoints > 1) ||
            screen.width < 850
        );
    }

    updateWidth() {
        this.width = window.innerWidth;
        this.isMobile = this.isMobileDevice();
        if (this.isMobile) {
            this.currentPage = 'noAccess';
        }
    }

    async handleMessage(message) {
        if (this.isMobile) {
            return;
        }
        if (message.type === 'SESSION_EXPIRED') {
            clearSessionState();
            this.employeeContext = null;
            this.currentPage = 'login';
        } else if (message.type === 'PAGE') {
            if (message.page === 'login') {
                const token = getSessionToken();
                if (token) {
                    try {
                        await logoutApex({ sessionToken: token });
                    } catch (e) {
                        // Ignore logout network failures after clearing local state
                    }
                }
                clearSessionState();
                this.employeeContext = null;
            }
            this.currentPage = message.page;
        }
    }

    handleAuthenticated(event) {
        const detail = event.detail || {};
        this.employeeContext = detail.employee || null;
        this.currentPage = detail.portalType === 'admin' ? 'adminNotice' : 'home';
    }

    navigatePage(event) {
        const target = event.detail;
        if (target === 'login') {
            this.resetToken = null;
        }
        this.currentPage = target;
    }

    async handleAdminLogout() {
        const token = getSessionToken();
        if (token) {
            try {
                await logoutApex({ sessionToken: token });
            } catch (e) {
                // Ignore
            }
        }
        clearSessionState();
        this.employeeContext = null;
        this.currentPage = 'login';
    }

    get adminDisplayName() {
        return this.employeeContext?.name || 'Administrator';
    }

    get adminDisplayEmail() {
        return this.employeeContext?.email || '';
    }

    get isLogin() {
        return !this.isMobile && this.currentPage === 'login';
    }
    get isActivateAccount() {
        return !this.isMobile && this.currentPage === 'activateAccount';
    }
    get isHome() {
        return !this.isMobile && this.currentPage === 'home' && !this.employeeContext?.isAdmin;
    }
    get isAdminNotice() {
        return !this.isMobile && this.currentPage === 'adminNotice' && this.employeeContext?.isAdmin;
    }
    get isVerifyMail() {
        return !this.isMobile && this.currentPage === 'forgetPassword';
    }
    get isNewPassword() {
        return !this.isMobile && this.currentPage === 'newPassword';
    }
}
