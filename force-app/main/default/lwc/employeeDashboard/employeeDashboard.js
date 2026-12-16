import { LightningElement, api, track, wire } from 'lwc';
import { MessageContext, subscribe, unsubscribe } from 'lightning/messageService';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';
import getEmployeeDashboard from '@salesforce/apex/Reports.getEmployeeDashboard';
import {
    REQUIRED_DAILY_MINUTES,
    formatMinutesToDuration,
    formatReadableDateIST,
    getSessionToken,
    getTodayIST,
    handleSessionExpired,
    isUnauthorizedError,
    showAlert
} from 'c/utils';

export default class EmployeeDashboard extends LightningElement {
    @api employeeContext = null;

    @track dashboard = null;
    isLoading = false;
    subscription = null;

    @wire(MessageContext)
    messageContext;

    connectedCallback() {
        if (!this.subscription && this.messageContext) {
            this.subscription = subscribe(this.messageContext, MY_CHANNEL, (msg) => {
                if (msg && (msg.type === 'PUNCHIN' || msg.type === 'PUNCHOUT')) {
                    this.loadDashboard();
                }
            });
        }
        this.loadDashboard();
    }

    disconnectedCallback() {
        if (this.subscription) {
            unsubscribe(this.subscription);
            this.subscription = null;
        }
    }

    async loadDashboard() {
        const sessionToken = getSessionToken();
        if (!sessionToken) {
            handleSessionExpired(this);
            return;
        }

        this.isLoading = true;
        try {
            this.dashboard = await getEmployeeDashboard({ sessionToken });
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                showAlert(this, 'Error', 'Unable to load dashboard summary.', 'error');
            }
        } finally {
            this.isLoading = false;
        }
    }

    get greetingName() {
        return (
            this.dashboard?.firstName ||
            this.employeeContext?.firstName ||
            this.employeeContext?.name ||
            'Employee'
        );
    }

    get todayHeaderSubtitle() {
        const dateStr = this.dashboard?.todayDate || getTodayIST();
        return `${formatReadableDateIST(dateStr)} (Asia/Kolkata)`;
    }

    get attendanceCtaLabel() {
        const status = this.dashboard?.attendanceStatus;
        if (status === 'Punched In') {
            return 'Punch Out';
        }
        if (status === 'Punched Out') {
            return 'View Attendance';
        }
        return 'Punch In';
    }

    get attendanceCtaClass() {
        const status = this.dashboard?.attendanceStatus;
        if (status === 'Punched In') {
            return 'ts-btn ts-btn-danger';
        }
        return 'ts-btn ts-btn-primary';
    }

    get attendanceBadgeClass() {
        const status = this.dashboard?.attendanceStatus;
        if (status === 'Punched Out') {
            return this.dashboard?.onTime ? 'ts-badge ts-badge-success' : 'ts-badge ts-badge-warning';
        }
        if (status === 'Punched In') {
            return 'ts-badge ts-badge-info';
        }
        return 'ts-badge';
    }

    get todayPunchSummary() {
        if (!this.dashboard || this.dashboard.attendanceStatus === 'Not Punched In') {
            return 'Not yet punched in today';
        }
        const inTime = this.dashboard.punchInTime ? this.dashboard.punchInTime.slice(0, 5) : '--:--';
        const outTime = this.dashboard.punchOutTime ? this.dashboard.punchOutTime.slice(0, 5) : 'Active';
        const loc = this.dashboard.workLocation || '--';
        return `${inTime} - ${outTime} (${loc})`;
    }

    get workedTodayDisplay() {
        return formatMinutesToDuration(this.dashboard?.workedMinutesToday || 0);
    }

    get targetDeltaDisplay() {
        const req = this.dashboard?.requiredDailyMinutes || REQUIRED_DAILY_MINUTES;
        const remaining = this.dashboard?.remainingMinutesToday ?? req;
        const overtime = this.dashboard?.overtimeMinutesToday || 0;
        if (overtime > 0) {
            return `${formatMinutesToDuration(overtime)} above ${formatMinutesToDuration(req)} target`;
        }
        if (remaining === 0 && (this.dashboard?.workedMinutesToday || 0) >= req) {
            return `${formatMinutesToDuration(req)} daily target met`;
        }
        return `${formatMinutesToDuration(remaining)} left of ${formatMinutesToDuration(req)}`;
    }

    get todayLoggedDisplay() {
        return formatMinutesToDuration(this.dashboard?.todayLoggedMinutes || 0);
    }

    get loggedMetaDisplay() {
        const count = this.dashboard?.todayTaskCount || 0;
        const diff = this.dashboard?.attendanceVsLoggedDiffMinutes || 0;
        const entryText = `${count} ${count === 1 ? 'entry' : 'entries'}`;
        if (diff === 0) {
            return `${entryText} | Matches attendance`;
        }
        const direction = diff > 0 ? 'unlogged vs attendance' : 'above attendance';
        return `${entryText} | ${formatMinutesToDuration(Math.abs(diff))} ${direction}`;
    }

    get weeklyLoggedDisplay() {
        return formatMinutesToDuration(this.dashboard?.weeklyLoggedMinutes || 0);
    }

    get weeklyMetaDisplay() {
        const days = this.dashboard?.weeklyAttendanceDays || 0;
        const onTime = this.dashboard?.weeklyCompletedDays || 0;
        return `${days} attendance days (${onTime} On Time)`;
    }

    get recentTodayTasks() {
        return (this.dashboard?.recentTodayTasks || []).map((t) => ({
            ...t,
            categoryLabel: t.otherCategory ? `${t.category} (${t.otherCategory})` : t.category || 'Uncategorized',
            timeRange: `${t.startTime || '--:--'} - ${t.endTime || '--:--'}`,
            durationDisplay: formatMinutesToDuration(t.durationMinutes)
        }));
    }

    get hasTodayTasks() {
        return this.recentTodayTasks.length > 0;
    }

    get recentAttendance() {
        return (this.dashboard?.recentAttendance || []).map((att) => ({
            ...att,
            workDateDisplay: formatReadableDateIST(att.workDate) || att.workDate,
            inOutDisplay: `${att.punchInTime ? att.punchInTime.slice(0, 5) : '--:--'} / ${
                att.punchOutTime ? att.punchOutTime.slice(0, 5) : '--:--'
            }`,
            badgeClass:
                att.statusLabel === 'On Time'
                    ? 'ts-badge ts-badge-success'
                    : att.statusLabel === 'Early Out'
                      ? 'ts-badge ts-badge-warning'
                      : 'ts-badge ts-badge-info'
        }));
    }

    get hasRecentAttendance() {
        return this.recentAttendance.length > 0;
    }

    handleGoAttendance() {
        this.dispatchEvent(new CustomEvent('navigatepage', { detail: { page: 'attendance' } }));
    }

    handleGoTimesheet() {
        this.dispatchEvent(new CustomEvent('navigatepage', { detail: { page: 'timesheet' } }));
    }

    handleGoReports() {
        this.dispatchEvent(new CustomEvent('navigatepage', { detail: { page: 'reports' } }));
    }
}
