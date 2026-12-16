import { LightningElement, api, track, wire } from 'lwc';
import { MessageContext, publish, subscribe, unsubscribe } from 'lightning/messageService';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';
import logoutApex from '@salesforce/apex/AuthController.logout';
import {
    clearSessionState,
    formatReadableDateIST,
    getFormattedNameAndAbbreviation,
    getSessionToken,
    getTodayIST
} from 'c/utils';

const EMPLOYEE_NAV_ITEMS = [
    { id: 'dashboard', label: 'Dashboard', iconName: 'utility:home' },
    { id: 'attendance', label: 'Attendance', iconName: 'utility:clock' },
    { id: 'timesheet', label: 'Timesheet', iconName: 'utility:task' },
    { id: 'reports', label: 'Reports', iconName: 'utility:chart' },
    { id: 'profile', label: 'Profile', iconName: 'utility:user' }
];

export default class PortalShell extends LightningElement {
    @api employeeContext = null;
    @api portalType = 'employee';

    @track activePage = 'dashboard';
    @track isCollapsed = false;
    @track isLoggingOut = false;

    subscription;

    @wire(MessageContext)
    messageContext;

    connectedCallback() {
        if (window.innerWidth && window.innerWidth < 1024) {
            this.isCollapsed = true;
        }
        if (!this.subscription && this.messageContext) {
            this.subscription = subscribe(this.messageContext, MY_CHANNEL, (message) =>
                this.handleChannelMessage(message)
            );
        }
    }

    disconnectedCallback() {
        if (this.subscription) {
            unsubscribe(this.subscription);
            this.subscription = null;
        }
    }

    handleChannelMessage(message) {
        if (!message) {
            return;
        }
        if (message.type === 'NAVIGATE' && message.page) {
            this.selectPage(message.page);
        } else if (message.type === 'PAGE' && message.page && message.page !== 'login') {
            this.selectPage(message.page);
        }
    }

    get shellContainerClass() {
        return this.isCollapsed ? 'ts-shell ts-shell-collapsed' : 'ts-shell';
    }

    get navConfig() {
        return EMPLOYEE_NAV_ITEMS;
    }

    get navItems() {
        return this.navConfig.map((item) => {
            const isActive = item.id === this.activePage;
            return {
                ...item,
                isActive,
                cssClass: isActive ? 'ts-nav-item ts-nav-item-active' : 'ts-nav-item',
                ariaCurrent: isActive ? 'page' : 'false',
                tooltip: this.isCollapsed ? item.label : ''
            };
        });
    }

    get activePageLabel() {
        const match = this.navConfig.find((item) => item.id === this.activePage);
        return match ? match.label : 'Dashboard';
    }

    get todayIstDisplay() {
        return formatReadableDateIST(getTodayIST());
    }

    get userNameParts() {
        const first = this.employeeContext?.firstName || '';
        const last = this.employeeContext?.lastName || '';
        if (first || last) {
            return getFormattedNameAndAbbreviation(first, last);
        }
        const rawName = (this.employeeContext?.name || 'Employee').trim();
        const tokens = rawName.split(/\s+/);
        return getFormattedNameAndAbbreviation(tokens[0] || '', tokens.slice(1).join(' '));
    }

    get userDisplayName() {
        return this.userNameParts.fullName;
    }

    get userAbbreviation() {
        return this.userNameParts.profileText;
    }

    get userRoleLabel() {
        if (this.employeeContext?.isTeamLead || this.employeeContext?.role === 'Team Lead') {
            return 'Team Lead';
        }
        return this.employeeContext?.role || 'Employee';
    }

    get isExpandedAria() {
        return String(!this.isCollapsed);
    }

    get toggleButtonLabel() {
        return this.isCollapsed ? 'Expand sidebar' : 'Collapse sidebar';
    }

    get collapseIconName() {
        return this.isCollapsed ? 'utility:chevronright' : 'utility:chevronleft';
    }

    get isDashboard() {
        return this.activePage === 'dashboard';
    }

    get isAttendance() {
        return this.activePage === 'attendance';
    }

    get isTimesheet() {
        return this.activePage === 'timesheet';
    }

    get isReports() {
        return this.activePage === 'reports';
    }

    get isProfile() {
        return this.activePage === 'profile';
    }

    selectPage(pageId) {
        const valid = this.navConfig.some((item) => item.id === pageId);
        if (valid) {
            this.activePage = pageId;
        }
    }

    handleNavClick(event) {
        const targetId = event.currentTarget?.dataset?.navId;
        if (targetId) {
            this.selectPage(targetId);
        }
    }

    handleChildNavigate(event) {
        const targetId = event.detail?.page || event.detail;
        if (targetId) {
            this.selectPage(targetId);
        }
    }

    handleOpenProfile() {
        this.selectPage('profile');
    }

    toggleSidebar() {
        this.isCollapsed = !this.isCollapsed;
    }

    handleNavKeyDown(event) {
        const items = Array.from(this.template.querySelectorAll('.ts-nav-item'));
        if (!items.length) {
            return;
        }
        const currentIndex = items.indexOf(this.template.activeElement);
        let nextIndex = currentIndex;

        if (event.key === 'ArrowDown') {
            event.preventDefault();
            nextIndex = currentIndex < items.length - 1 ? currentIndex + 1 : 0;
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            nextIndex = currentIndex > 0 ? currentIndex - 1 : items.length - 1;
        } else if (event.key === 'Home') {
            event.preventDefault();
            nextIndex = 0;
        } else if (event.key === 'End') {
            event.preventDefault();
            nextIndex = items.length - 1;
        } else {
            return;
        }

        if (items[nextIndex]) {
            items[nextIndex].focus();
        }
    }

    async handleLogout() {
        this.isLoggingOut = true;
        const token = getSessionToken();
        try {
            if (token) {
                await logoutApex({ sessionToken: token });
            }
        } catch {
            // Clear client state even if server logout call fails
        } finally {
            clearSessionState();
            this.isLoggingOut = false;
            if (this.messageContext) {
                publish(this.messageContext, MY_CHANNEL, { type: 'PAGE', page: 'login' });
            }
            this.dispatchEvent(new CustomEvent('logout'));
        }
    }
}
