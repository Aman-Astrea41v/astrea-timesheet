import { LightningElement, api, track, wire } from 'lwc';
import { MessageContext, subscribe, unsubscribe } from 'lightning/messageService';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';
import getDailyTimesheetEntries from '@salesforce/apex/Tasks.getDailyTimesheetEntries';
import createTask from '@salesforce/apex/Tasks.createTask';
import updateTask from '@salesforce/apex/Tasks.updateTask';
import getUserPunchStatus from '@salesforce/apex/Reports.getUserPunchStatus';
import {
    formatMinutesToDuration,
    formatReadableDateIST,
    getSessionToken,
    getTodayIST,
    handleSessionExpired,
    isUnauthorizedError,
    msToTime,
    showAlert
} from 'c/utils';

const DAILY_CAP_MINUTES = 720;
const CATEGORY_VALUES = [
    'Salesforce Admin',
    'Apex',
    'LWC',
    'Aura',
    'Integration',
    'Agentforce',
    'Service Cloud',
    'Others'
];

export default class EmployeeTimesheet extends LightningElement {
    @api employeeContext = null;

    @track entries = [];
    @track todayPunchStatus = { punchedIn: false, punchedOut: false };
    @track formState = this.buildEmptyForm();

    todayIst = '';
    selectedDate = '';
    isLoading = false;
    isSaving = false;
    showForm = false;
    isEditMode = false;
    formError = '';
    subscription = null;

    @wire(MessageContext)
    messageContext;

    connectedCallback() {
        this.todayIst = getTodayIST();
        this.selectedDate = this.todayIst;
        if (!this.subscription && this.messageContext) {
            this.subscription = subscribe(this.messageContext, MY_CHANNEL, (msg) => {
                if (msg && (msg.type === 'PUNCHIN' || msg.type === 'PUNCHOUT')) {
                    this.loadData();
                }
            });
        }
        this.loadData();
    }

    disconnectedCallback() {
        if (this.subscription) {
            unsubscribe(this.subscription);
            this.subscription = null;
        }
    }

    buildEmptyForm() {
        return {
            id: null,
            taskName: '',
            description: '',
            category: 'Salesforce Admin',
            otherCategory: '',
            hours: '1',
            minutes: '0',
            startTime: '09:30',
            endTime: '10:30'
        };
    }

    async loadData() {
        const sessionToken = getSessionToken();
        if (!sessionToken) {
            handleSessionExpired(this);
            return;
        }
        this.isLoading = true;
        try {
            const [entryList, punchRes] = await Promise.all([
                getDailyTimesheetEntries({ sessionToken, specificDate: this.selectedDate }),
                getUserPunchStatus({ sessionToken, specificDate: this.todayIst })
            ]);
            this.entries = (entryList || []).map((item) => ({
                ...item,
                categoryLabel: item.otherCategory
                    ? `${item.category} (${item.otherCategory})`
                    : item.category || 'Uncategorized',
                timeRange: `${item.startTime || '--:--'} - ${item.endTime || '--:--'}`,
                durationDisplay: formatMinutesToDuration(item.durationMinutes)
            }));
            this.todayPunchStatus = {
                punchedIn: punchRes?.punchedIn === 'true',
                punchedOut: punchRes?.punchedOut === 'true'
            };
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                const msg = err?.body?.message || 'Failed to load timesheet entries.';
                showAlert(this, 'Error', msg, 'error');
            }
        } finally {
            this.isLoading = false;
        }
    }

    get isSelectedToday() {
        return this.selectedDate === this.todayIst;
    }

    get selectedDateReadable() {
        return formatReadableDateIST(this.selectedDate) || this.selectedDate;
    }

    get dailyLoggedMinutes() {
        return this.entries.reduce((sum, item) => sum + (Number(item.durationMinutes) || 0), 0);
    }

    get dailyLoggedDisplay() {
        return formatMinutesToDuration(this.dailyLoggedMinutes);
    }

    get remainingCapDisplay() {
        return formatMinutesToDuration(Math.max(0, DAILY_CAP_MINUTES - this.dailyLoggedMinutes));
    }

    get entriesCountText() {
        const len = this.entries.length;
        return `${len} ${len === 1 ? 'entry' : 'entries'} recorded`;
    }

    get attendanceStateLabel() {
        if (!this.todayPunchStatus.punchedIn) {
            return 'Not Punched In';
        }
        return this.todayPunchStatus.punchedOut ? 'Punched Out' : 'Punched In';
    }

    get editingPolicyHint() {
        if (!this.isSelectedToday) {
            return 'Historical entries are read-only';
        }
        if (this.todayPunchStatus.punchedOut) {
            return 'Today\'s entries remain editable after punch-out';
        }
        return this.todayPunchStatus.punchedIn
            ? 'You can add or edit today\'s entries'
            : 'Punch in first to add new entries';
    }

    get isAddDisabled() {
        return !this.isSelectedToday || !this.todayPunchStatus.punchedIn;
    }

    get hasEntries() {
        return this.entries.length > 0;
    }

    get formHeading() {
        return this.isEditMode ? 'Edit Today\'s Timesheet Entry' : 'New Timesheet Entry (Today IST)';
    }

    get saveButtonLabel() {
        return this.isSaving ? 'Saving...' : this.isEditMode ? 'Update Entry' : 'Save Entry';
    }

    get showOtherCategoryInput() {
        return this.formState.category === 'Others';
    }

    get categoryOptions() {
        return CATEGORY_VALUES.map((val) => ({
            label: val,
            value: val,
            selected: val === this.formState.category
        }));
    }

    get hoursOptions() {
        return Array.from({ length: 13 }, (_, i) => ({
            value: String(i),
            label: `${i} hr`,
            selected: String(i) === String(this.formState.hours)
        }));
    }

    get minutesOptions() {
        return Array.from({ length: 60 }, (_, i) => ({
            value: String(i),
            label: `${i} min`,
            selected: String(i) === String(this.formState.minutes)
        }));
    }

    shiftDate(daysDelta) {
        const [y, m, d] = this.selectedDate.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d + daysDelta, 12, 0, 0));
        return dt.toISOString().slice(0, 10);
    }

    async handlePrevDay() {
        this.selectedDate = this.shiftDate(-1);
        this.showForm = false;
        await this.loadData();
    }

    async handleNextDay() {
        if (this.isSelectedToday) {
            return;
        }
        const candidate = this.shiftDate(1);
        this.selectedDate = candidate > this.todayIst ? this.todayIst : candidate;
        this.showForm = false;
        await this.loadData();
    }

    async handleJumpToday() {
        if (this.isSelectedToday) {
            return;
        }
        this.selectedDate = this.todayIst;
        this.showForm = false;
        await this.loadData();
    }

    async handleDateChange(event) {
        const val = event.target.value;
        if (!val) {
            return;
        }
        if (val > this.todayIst) {
            showAlert(this, 'Invalid Date', 'Future dates are not allowed.', 'warning');
            this.selectedDate = this.todayIst;
        } else {
            this.selectedDate = val;
        }
        this.showForm = false;
        await this.loadData();
    }

    handleOpenCreate() {
        if (this.isAddDisabled) {
            return;
        }
        this.isEditMode = false;
        this.formError = '';
        this.formState = this.buildEmptyForm();
        this.showForm = true;
    }

    handleOpenEdit(event) {
        const targetId = event.currentTarget?.dataset?.id;
        const target = this.entries.find((item) => item.id === targetId);
        if (!target || !target.canEdit || !this.isSelectedToday) {
            showAlert(this, 'Restricted', 'Only current-day timesheet entries can be edited.', 'warning');
            return;
        }
        const totalMins = Number(target.durationMinutes) || 0;
        this.isEditMode = true;
        this.formError = '';
        this.formState = {
            id: target.id,
            taskName: target.taskName || '',
            description: target.description || '',
            category: target.category || 'Salesforce Admin',
            otherCategory: target.otherCategory || '',
            hours: String(Math.floor(totalMins / 60)),
            minutes: String(totalMins % 60),
            startTime: target.startTime || '09:30',
            endTime: target.endTime || '10:30'
        };
        this.showForm = true;
    }

    handleCloseForm() {
        this.showForm = false;
        this.formError = '';
        this.formState = this.buildEmptyForm();
    }

    handleFormFieldChange(event) {
        const field = event.target?.dataset?.formField;
        const val = event.target?.value;
        if (!field) {
            return;
        }
        const next = { ...this.formState, [field]: val };
        if (field === 'hours' || field === 'minutes' || field === 'startTime') {
            next.endTime = this.computeEndTime(next.startTime, next.hours, next.minutes);
        }
        if (field === 'category' && val !== 'Others') {
            next.otherCategory = '';
        }
        this.formState = next;
        this.formError = '';
    }

    computeEndTime(startTime, hoursStr, minutesStr) {
        if (!startTime || !startTime.includes(':')) {
            return '';
        }
        const [hh, mm] = startTime.split(':').map(Number);
        const startMs = (hh * 60 + mm) * 60 * 1000;
        const durationMs = ((parseInt(hoursStr, 10) || 0) * 60 + (parseInt(minutesStr, 10) || 0)) * 60 * 1000;
        return msToTime(startMs + durationMs);
    }

    async handleSaveEntry() {
        if (this.isSaving) {
            return;
        }
        const title = (this.formState.taskName || '').trim();
        const desc = (this.formState.description || '').trim();
        const hrs = parseInt(this.formState.hours, 10) || 0;
        const mins = parseInt(this.formState.minutes, 10) || 0;
        const duration = hrs * 60 + mins;

        if (!title) {
            this.formError = 'Task title is required.';
            return;
        }
        if (!desc) {
            this.formError = 'Work description is mandatory.';
            return;
        }
        if (duration <= 0 || duration > DAILY_CAP_MINUTES) {
            this.formError = 'Duration must be between 1 minute and 720 minutes (12 hours).';
            return;
        }
        if (this.formState.category === 'Others' && !(this.formState.otherCategory || '').trim()) {
            this.formError = 'Please specify the category name for Others.';
            return;
        }
        if (!this.formState.startTime || !this.formState.endTime || this.formState.endTime <= this.formState.startTime) {
            this.formError = 'End time must be within the same day and after start time.';
            return;
        }

        const otherEntriesTotal = this.entries.reduce((sum, item) => {
            if (this.isEditMode && item.id === this.formState.id) {
                return sum;
            }
            return sum + (Number(item.durationMinutes) || 0);
        }, 0);
        if (otherEntriesTotal + duration > DAILY_CAP_MINUTES) {
            this.formError = 'Total daily logged time cannot exceed 720 minutes (12 hours).';
            return;
        }

        const sessionToken = getSessionToken();
        if (!sessionToken) {
            handleSessionExpired(this);
            return;
        }

        this.isSaving = true;
        this.formError = '';
        try {
            if (this.isEditMode) {
                await updateTask({
                    sessionToken,
                    taskId: this.formState.id,
                    taskName: title,
                    taskDescription: desc,
                    Duration: duration,
                    startTime: this.formState.startTime,
                    endTime: this.formState.endTime,
                    category: this.formState.category,
                    otherCategory: this.formState.otherCategory
                });
                showAlert(this, 'Updated', 'Timesheet entry updated.', 'success');
            } else {
                await createTask({
                    sessionToken,
                    specificDate: this.todayIst,
                    taskName: title,
                    taskDescription: desc,
                    Duration: duration,
                    startTime: this.formState.startTime,
                    endTime: this.formState.endTime,
                    category: this.formState.category,
                    otherCategory: this.formState.otherCategory
                });
                showAlert(this, 'Saved', 'Timesheet entry added.', 'success');
            }
            this.handleCloseForm();
            await this.loadData();
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                this.formError = err?.body?.message || 'Unable to save timesheet entry.';
                showAlert(this, 'Error', this.formError, 'error');
            }
        } finally {
            this.isSaving = false;
        }
    }
}
