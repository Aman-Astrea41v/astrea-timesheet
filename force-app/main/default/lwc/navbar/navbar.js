import { api, LightningElement, wire } from 'lwc';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';
import { publish, MessageContext } from 'lightning/messageService';
import {
    getSessionToken,
    setCookies,
    showAlert,
    checkForPunchOutIs9Hour,
    getFormattedNameAndAbbreviation,
    getTodayIST,
    getTimeIST,
    isUnauthorizedError,
    handleSessionExpired
} from 'c/utils';
import punchInUserApex from '@salesforce/apex/Reports.punchInUserApex';
import punchOutUserApex from '@salesforce/apex/Reports.punchOutUserApex';
import getUserPunchStatus from '@salesforce/apex/Reports.getUserPunchStatus';
import getMyProfile from '@salesforce/apex/Users.getMyProfile';

export default class Navbar extends LightningElement {
    @api employeeContext;

    showPunchModal = false;
    workingMode;
    punchedIn;
    punchedOut;
    userDropdown = false;
    punchInTime;
    showWarning = false;
    timeLeft;
    fullName;
    profileText;
    userEmail;
    isLoading = false;

    showVideoCapture = false;
    punchStatus = null;
    isPunchOutAnyway = false;

    @wire(MessageContext)
    messageContext;

    async connectedCallback() {
        try {
            this.isLoading = true;
            const sessionToken = getSessionToken();
            if (!sessionToken) {
                handleSessionExpired(this);
                return;
            }

            const profile = await getMyProfile({ sessionToken });
            const formattedName = getFormattedNameAndAbbreviation(profile?.firstName, profile?.lastName);
            this.profileText = formattedName?.profileText;
            this.fullName = formattedName?.fullName;
            this.userEmail = profile?.email;

            const specificDate = getTodayIST();
            const reportData = await getUserPunchStatus({ sessionToken, specificDate });
            this.punchInTime = reportData.punchInTime;
            this.workingMode = reportData.workMode;

            if (reportData.punchedIn === 'true' && reportData.punchedOut === 'false') {
                this.punchedIn = false;
                this.punchedOut = true;
            } else if (reportData.punchedIn === 'false' && reportData.punchedOut === 'false') {
                this.punchedIn = true;
                this.punchedOut = false;
            } else if (reportData.punchedIn === 'true' && reportData.punchedOut === 'true') {
                this.punchedIn = false;
                this.punchedOut = false;
            }
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                showAlert(this, 'Error', 'Unable to load header status.', 'error');
            }
        } finally {
            this.isLoading = false;
        }
    }

    async openPunchForm(event) {
        if (event.detail.punchstatus === 'punchin') {
            this.showPunchModal = true;
        } else {
            await this.punchOutUser();
        }
        this.userDropdown = false;
        this.showVideoCapture = false;
    }

    toggleUserDropdown() {
        this.userDropdown = !this.userDropdown;
    }

    get disablePunchIn() {
        return !this.workingMode;
    }

    handleOptionChange(event) {
        const radio = event.currentTarget.querySelector('input[type="radio"]');
        if (radio) {
            radio.checked = true;
            this.workingMode = radio.value;
        }
    }

    closeModal() {
        this.workingMode = '';
        this.showPunchModal = false;
    }

    closeWarningModal() {
        this.showWarning = false;
    }

    openVideoCapture(event) {
        const isTargetEvent = typeof event === 'object' && event !== null;
        this.isPunchOutAnyway = isTargetEvent && event.currentTarget?.dataset?.id === 'punchOutAnyway';
        this.punchStatus = isTargetEvent ? event.currentTarget?.name || event.target?.name : event;
        this.showVideoCapture = true;
    }

    closeVideoCapture() {
        this.showVideoCapture = false;
    }

    async punchInUser() {
        try {
            this.isLoading = true;
            const sessionToken = getSessionToken();
            if (!sessionToken) {
                handleSessionExpired(this);
                return;
            }

            this.showPunchModal = false;
            const nowTimeIST = getTimeIST();
            const todayIST = getTodayIST();

            const response = await punchInUserApex({
                sessionToken,
                punchInTime: nowTimeIST,
                specificDate: todayIST,
                workMode: this.workingMode
            });

            if (response) {
                this.punchedIn = false;
                this.punchedOut = true;
                this.punchInTime = nowTimeIST;
                publish(this.messageContext, MY_CHANNEL, {
                    type: 'PUNCHIN',
                    disableTask: this.punchedIn,
                    time: this.punchInTime,
                    workMode: this.workingMode
                });
                showAlert(this, 'Success', 'Punched In Successfully', 'success');
            } else {
                this.punchInTime = null;
                showAlert(this, 'Error!', 'Punched In Failed', 'error');
            }
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                showAlert(this, 'Error!', err?.body?.message || 'Punch In Failed', 'error');
            }
        } finally {
            this.isLoading = false;
        }
    }

    checkUserPunchHour(event) {
        try {
            const cleanPunchIn = (this.punchInTime || '').replace('Z', '').split('.')[0];
            let [h, m, s] = cleanPunchIn.split(':').map(Number);
            h = (h + 9) % 24;
            const expectedPunchOutTime = `${String(h).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}:${String(s || 0).padStart(2, '0')}`;

            const punchOutTime = getTimeIST();
            const response = checkForPunchOutIs9Hour(cleanPunchIn, punchOutTime);
            if (!response.status) {
                const { timeDifference } = checkForPunchOutIs9Hour(punchOutTime, expectedPunchOutTime);
                const hours = Math.floor(timeDifference / 60);
                const minutes = timeDifference % 60;
                this.timeLeft = timeDifference === 0 ? '0 H 0 M' : `${hours} H ${minutes} M`;
                this.showWarning = true;
            } else {
                this.openVideoCapture(event);
            }
        } catch (err) {
            showAlert(this, 'Error', 'Unable to verify punch duration.', 'error');
        }
    }

    async punchOutUser() {
        try {
            this.isLoading = true;
            const sessionToken = getSessionToken();
            if (!sessionToken) {
                handleSessionExpired(this);
                return;
            }

            const punchOutTime = getTimeIST();
            const todayIST = getTodayIST();
            this.showWarning = false;

            const cleanPunchIn = (this.punchInTime || '').replace('Z', '').split('.')[0];
            const status = checkForPunchOutIs9Hour(cleanPunchIn, punchOutTime).status;

            const response = await punchOutUserApex({
                sessionToken,
                punchOutTime,
                specificDate: todayIST,
                status,
                notifyEarlyPunchOut: this.isPunchOutAnyway
            });

            if (response) {
                this.punchedOut = false;
                this.isPunchOutAnyway = false;
                publish(this.messageContext, MY_CHANNEL, {
                    type: 'PUNCHOUT',
                    disableTask: true,
                    time: punchOutTime,
                    workMode: this.workingMode
                });
                showAlert(this, 'Success', 'Punched Out Successfully', 'success');
            } else {
                showAlert(this, 'Error!', 'Punched Out Failed', 'error');
            }
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                showAlert(this, 'Error!', err?.body?.message || 'Punch Out Failed', 'error');
            }
        } finally {
            this.isLoading = false;
        }
    }

    logOutUser() {
        publish(this.messageContext, MY_CHANNEL, { type: 'PAGE', page: 'login' });
        this.userDropdown = false;
    }

    gotoHome() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: 'taskbar' }));
        setCookies('activeChild', 'taskbar');
        this.userDropdown = false;
    }

    gotoProfile() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: 'profile' }));
        setCookies('activeChild', 'profile');
        this.userDropdown = false;
    }

    gotoReport() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: 'report' }));
        setCookies('activeChild', 'report');
        this.userDropdown = false;
    }
}
