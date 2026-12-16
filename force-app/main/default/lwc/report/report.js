import { LightningElement, track, wire } from 'lwc';
import { MessageContext } from 'lightning/messageService';
import getAttendanceHistory from '@salesforce/apex/Reports.getAttendanceHistory';
import getTimesheetReport from '@salesforce/apex/Tasks.getTimesheetReport';
import {
    formatMinutesToDuration,
    formatReadableDateIST,
    getSessionToken,
    getTodayIST,
    handleSessionExpired,
    isUnauthorizedError,
    showAlert,
    triggerCsvDownload
} from 'c/utils';

const PAGE_SIZE = 15;
const EXPORT_PAGE_SIZE = 100;
const MAX_EXPORT_PAGES = 20;
const CATEGORY_FILTER_VALUES = [
    'All',
    'Salesforce Admin',
    'Apex',
    'LWC',
    'Aura',
    'Integration',
    'Agentforce',
    'Service Cloud',
    'Others'
];

export default class Report extends LightningElement {
    @track attendanceRows = [];
    @track timesheetRows = [];
    @track categoryBreakdown = [];
    @track attMeta = {
        totalRecords: 0,
        totalWorkedMinutes: 0,
        onTimeDays: 0,
        earlyOutDays: 0,
        inProgressDays: 0,
        officeDays: 0,
        homeDays: 0,
        totalPages: 1,
        startDate: '',
        endDate: ''
    };
    @track tsMeta = {
        totalRecords: 0,
        totalMinutes: 0,
        totalPages: 1,
        startDate: '',
        endDate: ''
    };

    activeTab = 'attendance';
    isLoading = false;
    isExporting = false;
    startDate = '';
    endDate = '';
    statusFilter = 'All';
    workModeFilter = 'All';
    categoryFilter = 'All';
    pageNumber = 1;

    @wire(MessageContext)
    messageContext;

    connectedCallback() {
        const today = getTodayIST();
        this.endDate = today;
        this.startDate = this.computeOffsetDate(today, -29);
        this.loadActiveReport();
    }

    computeOffsetDate(baseDateStr, deltaDays) {
        const [y, m, d] = baseDateStr.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
        return dt.toISOString().slice(0, 10);
    }

    computeMondayOfWeek(baseDateStr) {
        const [y, m, d] = baseDateStr.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
        const day = dt.getUTCDay(); // 0 Sun .. 6 Sat
        const diffToMonday = day === 0 ? -6 : 1 - day;
        dt.setUTCDate(dt.getUTCDate() + diffToMonday);
        return dt.toISOString().slice(0, 10);
    }

    get isAttendanceTab() {
        return this.activeTab === 'attendance';
    }

    get isAttendanceTabAria() {
        return String(this.isAttendanceTab);
    }

    get isTimesheetTabAria() {
        return String(!this.isAttendanceTab);
    }

    get attendanceTabClass() {
        return this.isAttendanceTab ? 'ts-tab ts-tab-active' : 'ts-tab';
    }

    get timesheetTabClass() {
        return !this.isAttendanceTab ? 'ts-tab ts-tab-active' : 'ts-tab';
    }

    get categoryOptions() {
        return CATEGORY_FILTER_VALUES.map((val) => ({
            value: val,
            label: val === 'All' ? 'All Categories' : val,
            selected: val === this.categoryFilter
        }));
    }

    get statusFilterOptions() {
        return [
            { value: 'All', label: 'All Statuses' },
            { value: 'On Time', label: 'On Time' },
            { value: 'Early Out', label: 'Early Out' },
            { value: 'In Progress', label: 'In Progress' }
        ].map((o) => ({ ...o, selected: o.value === this.statusFilter }));
    }

    get workModeFilterOptions() {
        return [
            { value: 'All', label: 'All Locations' },
            { value: 'Office', label: 'Office' },
            { value: 'Home', label: 'Home' }
        ].map((o) => ({ ...o, selected: o.value === this.workModeFilter }));
    }

    get hasAttendanceRows() {
        return this.attendanceRows.length > 0;
    }

    get hasTimesheetRows() {
        return this.timesheetRows.length > 0;
    }

    get hasCategoryBreakdown() {
        return this.categoryBreakdown.length > 0;
    }

    get totalWorkedDisplay() {
        return formatMinutesToDuration(this.attMeta.totalWorkedMinutes);
    }

    get totalTsLoggedDisplay() {
        return formatMinutesToDuration(this.tsMeta.totalMinutes);
    }

    get totalPages() {
        return this.isAttendanceTab ? this.attMeta.totalPages : this.tsMeta.totalPages;
    }

    get showAttPagination() {
        return this.attMeta.totalPages > 1;
    }

    get showTsPagination() {
        return this.tsMeta.totalPages > 1;
    }

    get isFirstPage() {
        return this.pageNumber <= 1;
    }

    get isLastPage() {
        return this.pageNumber >= this.totalPages;
    }

    get isExportDisabled() {
        return (
            this.isLoading ||
            this.isExporting ||
            (this.isAttendanceTab ? !this.hasAttendanceRows : !this.hasTimesheetRows)
        );
    }

    get exportButtonLabel() {
        return this.isExporting ? 'Exporting CSV...' : 'Export CSV';
    }

    get exportScopeTitle() {
        return 'Exports all records matching the selected filters as a CSV file';
    }

    async loadActiveReport() {
        if (this.startDate && this.endDate && this.startDate > this.endDate) {
            showAlert(this, 'Invalid Range', 'Start date cannot be after end date.', 'warning');
            return;
        }
        const sessionToken = getSessionToken();
        if (!sessionToken) {
            handleSessionExpired(this);
            return;
        }
        this.isLoading = true;
        try {
            if (this.isAttendanceTab) {
                const res = await getAttendanceHistory({
                    sessionToken,
                    startDateStr: this.startDate,
                    endDateStr: this.endDate,
                    statusFilter: this.statusFilter,
                    workModeFilter: this.workModeFilter,
                    pageSize: PAGE_SIZE,
                    pageNumber: this.pageNumber
                });
                this.attMeta = {
                    totalRecords: res?.totalRecords || 0,
                    totalWorkedMinutes: res?.totalWorkedMinutes || 0,
                    onTimeDays: res?.onTimeDays || 0,
                    earlyOutDays: res?.earlyOutDays || 0,
                    inProgressDays: res?.inProgressDays || 0,
                    officeDays: res?.officeDays || 0,
                    homeDays: res?.homeDays || 0,
                    totalPages: res?.totalPages || 1,
                    startDate: res?.startDate || this.startDate,
                    endDate: res?.endDate || this.endDate
                };
                this.pageNumber = res?.pageNumber || 1;
                this.attendanceRows = (res?.records || []).map((row) => ({
                    ...row,
                    workDateDisplay: formatReadableDateIST(row.workDate) || row.workDate,
                    punchInDisplay: row.punchInTime ? row.punchInTime.slice(0, 5) : '--:--',
                    punchOutDisplay: row.punchOutTime ? row.punchOutTime.slice(0, 5) : '--:--',
                    workedDisplay: formatMinutesToDuration(row.workedMinutes),
                    loggedDisplay: formatMinutesToDuration(row.dailyLoggedMinutes),
                    badgeClass:
                        row.statusLabel === 'On Time'
                            ? 'ts-badge ts-badge-success'
                            : row.statusLabel === 'Early Out'
                              ? 'ts-badge ts-badge-warning'
                              : 'ts-badge ts-badge-info'
                }));
            } else {
                const res = await getTimesheetReport({
                    sessionToken,
                    startDateStr: this.startDate,
                    endDateStr: this.endDate,
                    categoryFilter: this.categoryFilter,
                    pageSize: PAGE_SIZE,
                    pageNumber: this.pageNumber
                });
                this.tsMeta = {
                    totalRecords: res?.totalRecords || 0,
                    totalMinutes: res?.totalMinutes || 0,
                    totalPages: res?.totalPages || 1,
                    startDate: res?.startDate || this.startDate,
                    endDate: res?.endDate || this.endDate
                };
                this.pageNumber = res?.pageNumber || 1;
                this.categoryBreakdown = (res?.categoryBreakdown || []).map((cat) => ({
                    ...cat,
                    durationDisplay: formatMinutesToDuration(cat.totalMinutes)
                }));
                this.timesheetRows = (res?.entries || []).map((entry) => ({
                    ...entry,
                    workDateDisplay: formatReadableDateIST(entry.workDate) || entry.workDate,
                    categoryLabel: entry.otherCategory
                        ? `${entry.category} (${entry.otherCategory})`
                        : entry.category || 'Uncategorized',
                    timeRange: `${entry.startTime || '--:--'} - ${entry.endTime || '--:--'}`,
                    durationDisplay: formatMinutesToDuration(entry.durationMinutes)
                }));
            }
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                showAlert(this, 'Error', err?.body?.message || 'Unable to load report.', 'error');
            }
        } finally {
            this.isLoading = false;
        }
    }

    handleTabChange(event) {
        const tab = event.currentTarget?.dataset?.tab;
        if (tab && tab !== this.activeTab) {
            this.activeTab = tab;
            this.pageNumber = 1;
            this.loadActiveReport();
        }
    }

    handleFilterChange(event) {
        const key = event.target?.dataset?.filter;
        const val = event.target?.value;
        if (key) {
            this[key] = val;
            this.pageNumber = 1;
        }
    }

    handlePresetRange(event) {
        const preset = event.currentTarget?.dataset?.preset;
        const today = getTodayIST();
        this.endDate = today;
        this.startDate =
            preset === 'week' ? this.computeMondayOfWeek(today) : this.computeOffsetDate(today, -29);
        this.pageNumber = 1;
        this.loadActiveReport();
    }

    handleRunReport() {
        this.pageNumber = 1;
        this.loadActiveReport();
    }

    handleFirstPage() {
        if (this.pageNumber > 1) {
            this.pageNumber = 1;
            this.loadActiveReport();
        }
    }

    handlePrevPage() {
        if (this.pageNumber > 1) {
            this.pageNumber -= 1;
            this.loadActiveReport();
        }
    }

    handleNextPage() {
        if (this.pageNumber < this.totalPages) {
            this.pageNumber += 1;
            this.loadActiveReport();
        }
    }

    handleLastPage() {
        if (this.pageNumber < this.totalPages) {
            this.pageNumber = this.totalPages;
            this.loadActiveReport();
        }
    }

    async handleExportCsv() {
        if (this.isExporting) {
            return;
        }
        const snapshot = {
            isAttendanceTab: this.isAttendanceTab,
            startDate: this.startDate,
            endDate: this.endDate,
            statusFilter: this.statusFilter,
            workModeFilter: this.workModeFilter,
            categoryFilter: this.categoryFilter
        };
        if (snapshot.startDate && snapshot.endDate && snapshot.startDate > snapshot.endDate) {
            showAlert(this, 'Invalid Range', 'Start date cannot be after end date.', 'warning');
            return;
        }
        const sessionToken = getSessionToken();
        if (!sessionToken) {
            handleSessionExpired(this);
            return;
        }

        this.isExporting = true;
        try {
            const downloadAnchor = this.template.querySelector('[data-id="csvDownload"]');
            if (!downloadAnchor) {
                throw new Error('CSV download element not found.');
            }
            if (snapshot.isAttendanceTab) {
                const exportRecords = await this.collectAllAttendanceForExport(sessionToken, snapshot);
                const headers = [
                    'Date',
                    'Day',
                    'Work Location',
                    'Punch In',
                    'Punch Out',
                    'Worked Minutes',
                    'Logged Minutes',
                    'Status'
                ];
                const rows = exportRecords.map((r) => [
                    r.workDate,
                    r.dayName,
                    r.workLocation,
                    r.punchInTime || '',
                    r.punchOutTime || '',
                    r.workedMinutes,
                    r.dailyLoggedMinutes,
                    r.statusLabel
                ]);
                triggerCsvDownload(
                    `attendance_${snapshot.startDate}_to_${snapshot.endDate}.csv`,
                    headers,
                    rows,
                    downloadAnchor
                );
                showAlert(
                    this,
                    'CSV Exported',
                    `Exported ${exportRecords.length} filtered attendance records.`,
                    'success'
                );
            } else {
                const exportEntries = await this.collectAllTimesheetsForExport(sessionToken, snapshot);
                const headers = [
                    'Date',
                    'Task',
                    'Description',
                    'Category',
                    'Start Time',
                    'End Time',
                    'Duration Minutes'
                ];
                const rows = exportEntries.map((t) => [
                    t.workDate,
                    t.taskName,
                    t.description,
                    t.otherCategory ? `${t.category} (${t.otherCategory})` : t.category || 'Uncategorized',
                    t.startTime,
                    t.endTime,
                    t.durationMinutes
                ]);
                triggerCsvDownload(
                    `timesheet_${snapshot.startDate}_to_${snapshot.endDate}.csv`,
                    headers,
                    rows,
                    downloadAnchor
                );
                showAlert(
                    this,
                    'CSV Exported',
                    `Exported ${exportEntries.length} filtered timesheet entries.`,
                    'success'
                );
            }
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                showAlert(
                    this,
                    'Export Failed',
                    err?.body?.message || err?.message || 'Unable to export CSV.',
                    'error'
                );
            }
        } finally {
            this.isExporting = false;
        }
    }

    async collectAllAttendanceForExport(sessionToken, snapshot) {
        const all = [];
        let page = 1;
        let maxPages = 1;
        let expectedTotal = null;
        do {
            // Sequential page fetch preserves deterministic server sort ordering across pages
            // eslint-disable-next-line no-await-in-loop
            const res = await getAttendanceHistory({
                sessionToken,
                startDateStr: snapshot.startDate,
                endDateStr: snapshot.endDate,
                statusFilter: snapshot.statusFilter,
                workModeFilter: snapshot.workModeFilter,
                pageSize: EXPORT_PAGE_SIZE,
                pageNumber: page
            });
            if (expectedTotal === null && typeof res?.totalRecords === 'number') {
                expectedTotal = res.totalRecords;
            }
            maxPages = res?.totalPages || 1;
            if (maxPages > MAX_EXPORT_PAGES) {
                throw new Error(
                    `Export exceeds the ${MAX_EXPORT_PAGES * EXPORT_PAGE_SIZE}-record limit (${expectedTotal ?? maxPages * EXPORT_PAGE_SIZE} matching records). Narrow your date range or filters and retry.`
                );
            }
            all.push(...(res?.records || []));
            page += 1;
        } while (page <= maxPages && page <= MAX_EXPORT_PAGES);

        if (page <= maxPages || (expectedTotal !== null && all.length < expectedTotal)) {
            throw new Error(
                `Unable to retrieve all ${expectedTotal ?? ''} matching attendance records safely. Narrow your filters and retry.`
            );
        }
        return all;
    }

    async collectAllTimesheetsForExport(sessionToken, snapshot) {
        const all = [];
        let page = 1;
        let maxPages = 1;
        let expectedTotal = null;
        do {
            // Sequential page fetch preserves deterministic server sort ordering across pages
            // eslint-disable-next-line no-await-in-loop
            const res = await getTimesheetReport({
                sessionToken,
                startDateStr: snapshot.startDate,
                endDateStr: snapshot.endDate,
                categoryFilter: snapshot.categoryFilter,
                pageSize: EXPORT_PAGE_SIZE,
                pageNumber: page
            });
            if (expectedTotal === null && typeof res?.totalRecords === 'number') {
                expectedTotal = res.totalRecords;
            }
            maxPages = res?.totalPages || 1;
            if (maxPages > MAX_EXPORT_PAGES) {
                throw new Error(
                    `Export exceeds the ${MAX_EXPORT_PAGES * EXPORT_PAGE_SIZE}-record limit (${expectedTotal ?? maxPages * EXPORT_PAGE_SIZE} matching entries). Narrow your date range or filters and retry.`
                );
            }
            all.push(...(res?.entries || []));
            page += 1;
        } while (page <= maxPages && page <= MAX_EXPORT_PAGES);

        if (page <= maxPages || (expectedTotal !== null && all.length < expectedTotal)) {
            throw new Error(
                `Unable to retrieve all ${expectedTotal ?? ''} matching timesheet entries safely. Narrow your filters and retry.`
            );
        }
        return all;
    }
}
