import { getCookies, getSessionToken } from 'c/utils';
import { api, LightningElement } from 'lwc';

export default class HomePage extends LightningElement {
    @api employeeContext;
    currentPage = 'taskbar';

    connectedCallback() {
        const token = getSessionToken();
        if (!token) {
            this.dispatchEvent(new CustomEvent('navigate', { detail: 'login' }));
            return;
        }
        const activePage = getCookies('activeChild');
        if (activePage && ['taskbar', 'profile', 'report'].includes(activePage)) {
            this.currentPage = activePage;
        } else {
            this.currentPage = 'taskbar';
        }
    }

    navigateTo(event) {
        this.currentPage = event.detail;
    }

    get isTaskbar() {
        return this.currentPage === 'taskbar';
    }

    get isProfile() {
        return this.currentPage === 'profile';
    }

    get isReport() {
        return this.currentPage === 'report';
    }
}
