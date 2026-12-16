import { LightningElement, api, track, wire } from 'lwc';
import { MessageContext, publish } from 'lightning/messageService';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';
import getEmployeeDashboard from '@salesforce/apex/Reports.getEmployeeDashboard';
import getAttendanceHistory from '@salesforce/apex/Reports.getAttendanceHistory';
import punchInUserApex from '@salesforce/apex/Reports.punchInUserApex';
import punchOutUserApex from '@salesforce/apex/Reports.punchOutUserApex';
import {
    REQUIRED_DAILY_MINUTES,
    checkForPunchOutIs9Hour,
    formatMinutesToDuration,
    formatReadableDateIST,
    formatSecondsToHMS,
    getSessionToken,
    getTimeIST,
    getTodayIST,
    handleSessionExpired,
    isUnauthorizedError,
    showAlert
} from 'c/utils';

const DEFAULT_PAGE_SIZE = 10;

export default class EmployeeAttendance extends LightningElement {
    @api employeeContext = null;

    @track statusData = null;
    @track historyRows = [];
    @track historyMeta = {
        totalRecords: 0,
        pageNumber: 1,
        totalPages: 1,
        onTimeDays: 0,
        earlyOutDays: 0
    };

    isLoading = false;
    isSubmitting = false;
    selectedWorkMode = 'Office';
    showEarlyConfirm = false;
    showCameraModal = false;
    pendingPhotoAction = '';
    pendingPunchOutCheck = null;

    filterStartDate = '';
    filterEndDate = '';
    filterStatus = 'All';
    filterWorkMode = 'All';
    pageNumber = 1;

    liveSeconds = 0;
    timerId = null;
    timerBasePerfMs = 0;
    timerInitialSeconds = 0;

    @wire(MessageContext)
    messageContext;

    connectedCallback() {
        const today = getTodayIST();
        this.filterEndDate = today;
        this.filterStartDate = this.computeDefaultStartDate(today, 29);
        this.loadAll();
    }

    disconnectedCallback() {
        this.clearTimer();
    }

    computeDefaultStartDate(endDateStr, daysBack) {
        const [y, m, d] = endDateStr.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d - daysBack, 12, 0, 0));
        return dt.toISOString().slice(0, 10);
    }

    async loadAll() {
        this.isLoading = true;
        try {
            await Promise.all([this.fetchTodayStatus(), this.fetchHistory()]);
        } finally {
            this.isLoading = false;
        }
    }

    async fetchTodayStatus() {
        const sessionToken = getSessionToken();
        if (!sessionToken) {
            handleSessionExpired(this);
            return;
        }
        try {
            const dash = await getEmployeeDashboard({ sessionToken });
            this.statusData = dash;
            this.configureLiveTimer(dash);
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                showAlert(this, 'Error', 'Unable to load attendance status.', 'error');
            }
        }
    }

    async fetchHistory() {
        const sessionToken = getSessionToken();
        if (!sessionToken) {
            handleSessionExpired(this);
            return;
        }
        try {
            const res = await getAttendanceHistory({
                sessionToken,
                startDateStr: this.filterStartDate,
                endDateStr: this.filterEndDate,
                statusFilter: this.filterStatus,
                workModeFilter: this.filterWorkMode,
                pageSize: DEFAULT_PAGE_SIZE,
                pageNumber: this.pageNumber
            });
            this.historyMeta = {
                totalRecords: res?.totalRecords || 0,
                pageNumber: res?.pageNumber || 1,
                totalPages: res?.totalPages || 1,
                onTimeDays: res?.onTimeDays || 0,
                earlyOutDays: res?.earlyOutDays || 0
            };
            this.pageNumber = this.historyMeta.pageNumber;
            this.historyRows = (res?.records || []).map((row) => ({
                ...row,
                workDateDisplay: formatReadableDateIST(row.workDate) || row.workDate,
                punchInDisplay: row.punchInTime ? row.punchInTime.slice(0, 5) : '--:--',
                punchOutDisplay: row.punchOutTime ? row.punchOutTime.slice(0, 5) : '--:--',
                workedDisplay: formatMinutesToDuration(row.workedMinutes),
                loggedDisplay: formatMinutesToDuration(row.dailyLoggedMinutes),
                badgeClass: this.mapBadgeClass(row.statusLabel)
            }));
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                const msg = err?.body?.message || 'Unable to load attendance history.';
                showAlert(this, 'Error', msg, 'error');
            }
        }
    }

    configureLiveTimer(dash) {
        this.clearTimer();
        if (!dash) {
            this.liveSeconds = 0;
            return;
        }
        if (dash.attendanceStatus === 'Punched In') {
            let initialSecs = (dash.workedMinutesToday || 0) * 60;
            if (dash.punchInEpochMs && dash.serverNowEpochMs) {
                initialSecs = Math.max(0, Math.floor((dash.serverNowEpochMs - dash.punchInEpochMs) / 1000));
            }
            this.timerInitialSeconds = initialSecs;
            this.timerBasePerfMs = Date.now();
            this.liveSeconds = initialSecs;
            // eslint-disable-next-line @lwc/lwc/no-async-operation
            this.timerId = setInterval(() => {
                const deltaSecs = Math.floor((Date.now() - this.timerBasePerfMs) / 1000);
                this.liveSeconds = this.timerInitialSeconds + Math.max(0, deltaSecs);
            }, 1000);
        } else {
            this.liveSeconds = (dash.workedMinutesToday || 0) * 60;
        }
    }

    clearTimer() {
        if (this.timerId) {
            clearInterval(this.timerId);
            this.timerId = null;
        }
    }

    mapBadgeClass(label) {
        if (label === 'On Time' || label === 'Punched Out') {
            return 'ts-badge ts-badge-success';
        }
        if (label === 'Early Out') {
            return 'ts-badge ts-badge-warning';
        }
        if (label === 'In Progress' || label === 'Punched In') {
            return 'ts-badge ts-badge-info';
        }
        return 'ts-badge';
    }

    get todayReadable() {
        return formatReadableDateIST(getTodayIST());
    }

    get statusLabel() {
        if (!this.statusData) {
            return 'Not Punched In';
        }
        if (this.statusData.attendanceStatus === 'Punched Out') {
            return this.statusData.onTime ? 'Completed (On Time)' : 'Completed (Early Out)';
        }
        return this.statusData.attendanceStatus || 'Not Punched In';
    }

    get statusBadgeClass() {
        if (!this.statusData) {
            return 'ts-badge';
        }
        if (this.statusData.attendanceStatus === 'Punched Out') {
            return this.statusData.onTime ? 'ts-badge ts-badge-success' : 'ts-badge ts-badge-warning';
        }
        return this.mapBadgeClass(this.statusData.attendanceStatus);
    }

    get canPunchIn() {
        return !this.statusData || this.statusData.attendanceStatus === 'Not Punched In';
    }

    get canPunchOut() {
        return this.statusData?.attendanceStatus === 'Punched In';
    }

    get isCompletedToday() {
        return this.statusData?.attendanceStatus === 'Punched Out';
    }

    get showControls() {
        return !this.showCameraModal && !this.showEarlyConfirm;
    }

    get punchInDisplay() {
        return this.statusData?.punchInTime ? `${this.statusData.punchInTime.slice(0, 5)} IST` : '--:--';
    }

    get punchOutDisplay() {
        return this.statusData?.punchOutTime ? `${this.statusData.punchOutTime.slice(0, 5)} IST` : '--:--';
    }

    get workLocationDisplay() {
        return this.statusData?.workLocation || '--';
    }

    get elapsedDisplay() {
        if (!this.statusData || this.statusData.attendanceStatus === 'Not Punched In') {
            return '00:00:00';
        }
        return formatSecondsToHMS(this.liveSeconds);
    }

    get requiredMinutes() {
        return this.statusData?.requiredDailyMinutes || REQUIRED_DAILY_MINUTES;
    }

    get requiredDurationDisplay() {
        return formatMinutesToDuration(this.requiredMinutes);
    }

    get currentWorkedMinutes() {
        return Math.floor(this.liveSeconds / 60);
    }

    get workedDurationReadable() {
        return formatMinutesToDuration(this.currentWorkedMinutes);
    }

    get remainingReadable() {
        return formatMinutesToDuration(Math.max(0, this.requiredMinutes - this.currentWorkedMinutes));
    }

    get progressPercent() {
        if (!this.requiredMinutes) {
            return 0;
        }
        return Math.min(100, Math.round((this.currentWorkedMinutes / this.requiredMinutes) * 100));
    }

    get progressBarStyle() {
        return `width: ${this.progressPercent}%;`;
    }

    get progressSummaryText() {
        const remaining = Math.max(0, this.requiredMinutes - this.currentWorkedMinutes);
        if (remaining === 0 && this.currentWorkedMinutes > 0) {
            const extra = this.currentWorkedMinutes - this.requiredMinutes;
            return extra > 0
                ? `Daily requirement met (+${formatMinutesToDuration(extra)} extra)`
                : 'Daily requirement met';
        }
        return `${formatMinutesToDuration(remaining)} remaining toward ${this.requiredDurationDisplay}`;
    }

    get cameraHeading() {
        return this.pendingPhotoAction === 'punchin'
            ? `Punch In Photo Verification (${this.selectedWorkMode})`
            : 'Punch Out Photo Verification';
    }

    get hasHistoryRecords() {
        return this.historyRows.length > 0;
    }

    get showPagination() {
        return this.historyMeta.totalPages > 1;
    }

    get pageNumberDisplay() {
        return this.historyMeta.pageNumber;
    }

    get totalPages() {
        return this.historyMeta.totalPages;
    }

    get totalRecords() {
        return this.historyMeta.totalRecords;
    }

    get isFirstPage() {
        return this.pageNumber <= 1;
    }

    get isLastPage() {
        return this.pageNumber >= this.totalPages;
    }

    get workModeSelectOptions() {
        return ['Office', 'Home'].map((val) => ({
            value: val,
            label: val,
            selected: val === this.selectedWorkMode
        }));
    }

    get statusFilterOptions() {
        return [
            { value: 'All', label: 'All Statuses' },
            { value: 'On Time', label: 'On Time' },
            { value: 'Early Out', label: 'Early Out' },
            { value: 'In Progress', label: 'In Progress' }
        ].map((o) => ({ ...o, selected: o.value === this.filterStatus }));
    }

    get workModeFilterOptions() {
        return [
            { value: 'All', label: 'All Locations' },
            { value: 'Office', label: 'Office' },
            { value: 'Home', label: 'Home' }
        ].map((o) => ({ ...o, selected: o.value === this.filterWorkMode }));
    }

    get historySummaryText() {
        return `${this.totalRecords} entries | ${this.historyMeta.onTimeDays} On Time | ${this.historyMeta.earlyOutDays} Early Out`;
    }

    handleWorkModeChange(event) {
        this.selectedWorkMode = event.target.value;
    }

    handleStartPunchIn() {
        if (this.isSubmitting || !this.canPunchIn) {
            return;
        }
        this.pendingPhotoAction = 'punchin';
        this.showEarlyConfirm = false;
        this.showCameraModal = true;
    }

    handleStartPunchOut() {
        if (this.isSubmitting || !this.canPunchOut) {
            return;
        }
        const nowTimeIst = getTimeIST();
        const inTime = this.statusData?.punchInTime || '09:00:00';
        const evalResult = checkForPunchOutIs9Hour(inTime, nowTimeIst);
        this.pendingPunchOutCheck = {
            punchOutTime: nowTimeIst,
            onTime: evalResult.status
        };

        if (!evalResult.status) {
            this.showEarlyConfirm = true;
        } else {
            this.pendingPhotoAction = 'punchout';
            this.showCameraModal = true;
        }
    }

    confirmEarlyPunchOut() {
        this.showEarlyConfirm = false;
        this.pendingPhotoAction = 'punchout';
        this.showCameraModal = true;
    }

    cancelEarlyPunchOut() {
        this.showEarlyConfirm = false;
        this.pendingPunchOutCheck = null;
    }

    handlePhotoCancelled() {
        this.showCameraModal = false;
        this.pendingPhotoAction = '';
        this.pendingPunchOutCheck = null;
    }

    async handlePhotoCaptured(event) {
        const action = event?.detail?.punchstatus || this.pendingPhotoAction;
        this.showCameraModal = false;
        this.isSubmitting = true;

        const sessionToken = getSessionToken();
        if (!sessionToken) {
            this.isSubmitting = false;
            handleSessionExpired(this);
            return;
        }

        const todayIst = getTodayIST();
        try {
            if (action === 'punchin') {
                const ok = await punchInUserApex({
                    sessionToken,
                    punchInTime: getTimeIST(),
                    specificDate: todayIst,
                    workMode: this.selectedWorkMode
                });
                if (!ok) {
                    showAlert(this, 'Notice', 'Attendance has already been recorded for today.', 'warning');
                } else {
                    showAlert(this, 'Punched In', `Punched in (${this.selectedWorkMode}) for today.`, 'success');
                    if (this.messageContext) {
                        publish(this.messageContext, MY_CHANNEL, { type: 'PUNCHIN' });
                    }
                }
            } else if (action === 'punchout') {
                const check = this.pendingPunchOutCheck || checkForPunchOutIs9Hour(this.statusData?.punchInTime || '09:00:00', getTimeIST());
                const finalTime = check.punchOutTime || getTimeIST();
                const onTime = typeof check.onTime === 'boolean' ? check.onTime : Boolean(check.status);
                const ok = await punchOutUserApex({
                    sessionToken,
                    punchOutTime: finalTime,
                    specificDate: todayIst,
                    status: onTime,
                    notifyEarlyPunchOut: !onTime
                });
                if (!ok) {
                    showAlert(this, 'Notice', 'Unable to punch out again for today.', 'warning');
                } else {
                    showAlert(this, 'Punched Out', 'Today\'s punch out has been recorded.', 'success');
                    if (this.messageContext) {
                        publish(this.messageContext, MY_CHANNEL, { type: 'PUNCHOUT' });
                    }
                }
            }
            await this.loadAll();
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                const msg = err?.body?.message || 'Failed to save attendance record.';
                showAlert(this, 'Error', msg, 'error');
            }
        } finally {
            this.isSubmitting = false;
            this.pendingPhotoAction = '';
            this.pendingPunchOutCheck = null;
        }
    }

    handleFilterChange(event) {
        const key = event.target?.dataset?.filter;
        const val = event.target?.value;
        if (key === 'startDate') {
            this.filterStartDate = val;
        } else if (key === 'endDate') {
            this.filterEndDate = val;
        } else if (key === 'status') {
            this.filterStatus = val;
        } else if (key === 'workMode') {
            this.filterWorkMode = val;
        }
    }

    async handleApplyFilters() {
        this.pageNumber = 1;
        await this.fetchHistory();
    }

    async handlePrevPage() {
        if (this.pageNumber > 1) {
            this.pageNumber -= 1;
            await this.fetchHistory();
        }
    }

    async handleNextPage() {
        if (this.pageNumber < this.totalPages) {
            this.pageNumber += 1;
            await this.fetchHistory();
        }
    }
}
