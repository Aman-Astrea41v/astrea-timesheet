import { createElement } from '@lwc/engine-dom';
import Report from 'c/report';
import getAttendanceHistory from '@salesforce/apex/Reports.getAttendanceHistory';
import getTimesheetReport from '@salesforce/apex/Tasks.getTimesheetReport';
import { publish, MessageContext } from 'lightning/messageService';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';
import TOAST_CHANNEL from '@salesforce/messageChannel/ToastMessage__c';

jest.mock('@salesforce/apex/Reports.getAttendanceHistory', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Tasks.getTimesheetReport', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = () =>
    Array.from({ length: 8 }).reduce((p) => p.then(() => Promise.resolve()), Promise.resolve());

describe('c-report', () => {
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjUrl = URL.revokeObjectURL;
    const OriginalBlob = global.Blob;

    afterEach(() => {
        jest.useRealTimers();
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        URL.createObjectURL = originalCreateObjectUrl;
        URL.revokeObjectURL = originalRevokeObjUrl;
        global.Blob = OriginalBlob;
        jest.clearAllMocks();
        jest.restoreAllMocks();
    });

    it('supports attendance pagination, filter reset, and multi-page LWS CSV export', async () => {
        sessionStorage.setItem('tsSessionToken', 'sess-rep-1');
        const createdBlobs = [];
        global.Blob = jest.fn((parts, options) => {
            const instance = new OriginalBlob(parts, options);
            createdBlobs.push({ parts, options, instance });
            return instance;
        });
        URL.createObjectURL = jest.fn(() => 'blob:mock-csv');
        URL.revokeObjectURL = jest.fn();
        jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

        const page1Rec = {
            id: 'a01',
            workDate: '2026-12-15',
            dayName: 'Tuesday',
            punchInTime: '09:30:00',
            punchOutTime: '18:30:00',
            workedMinutes: 540,
            dailyLoggedMinutes: 420,
            workLocation: 'Office',
            statusLabel: 'On Time'
        };
        const page2Rec = {
            id: 'a02',
            workDate: '2026-12-14',
            dayName: 'Monday',
            punchInTime: '09:15:00',
            punchOutTime: '18:15:00',
            workedMinutes: 540,
            dailyLoggedMinutes: 480,
            workLocation: 'Home',
            statusLabel: '=FORMULA_TEST'
        };

        getAttendanceHistory.mockImplementation(({ pageNumber, pageSize }) => {
            if (pageSize === 100 && pageNumber === 1) {
                return Promise.resolve({
                    records: [page1Rec],
                    totalRecords: 2,
                    totalPages: 2,
                    pageNumber: 1
                });
            }
            if (pageSize === 100 && pageNumber === 2) {
                return Promise.resolve({
                    records: [page2Rec],
                    totalRecords: 2,
                    totalPages: 2,
                    pageNumber: 2
                });
            }
            if (pageNumber === 2) {
                return Promise.resolve({
                    records: [page2Rec],
                    totalRecords: 18,
                    totalWorkedMinutes: 1080,
                    onTimeDays: 17,
                    earlyOutDays: 1,
                    inProgressDays: 0,
                    officeDays: 10,
                    homeDays: 8,
                    pageNumber: 2,
                    totalPages: 2,
                    startDate: '2026-11-16',
                    endDate: '2026-12-15'
                });
            }
            return Promise.resolve({
                records: [page1Rec],
                totalRecords: 18,
                totalWorkedMinutes: 1080,
                onTimeDays: 17,
                earlyOutDays: 1,
                inProgressDays: 0,
                officeDays: 10,
                homeDays: 8,
                pageNumber: 1,
                totalPages: 2,
                startDate: '2026-11-16',
                endDate: '2026-12-15'
            });
        });

        const element = createElement('c-report', { is: Report });
        document.body.appendChild(element);
        MessageContext.emit({});
        await flushPromises();

        expect(getAttendanceHistory).toHaveBeenCalledWith(
            expect.objectContaining({ sessionToken: 'sess-rep-1', pageNumber: 1, pageSize: 15 })
        );
        expect(element.shadowRoot.textContent).toContain('Page 1 of 2 (18 records)');
        expect(element.shadowRoot.textContent).toContain('Tuesday');

        const firstBtn = () => element.shadowRoot.querySelector('[data-action="first-page"]');
        const prevBtn = () => element.shadowRoot.querySelector('[data-action="prev-page"]');
        const nextBtn = () => element.shadowRoot.querySelector('[data-action="next-page"]');
        const lastBtn = () => element.shadowRoot.querySelector('[data-action="last-page"]');

        expect(firstBtn().disabled).toBe(true);
        expect(prevBtn().disabled).toBe(true);
        expect(nextBtn().disabled).toBe(false);
        expect(lastBtn().disabled).toBe(false);

        // Next page -> page 2
        nextBtn().click();
        await flushPromises();
        expect(getAttendanceHistory).toHaveBeenLastCalledWith(
            expect.objectContaining({ pageNumber: 2, pageSize: 15 })
        );
        expect(element.shadowRoot.textContent).toContain('Page 2 of 2 (18 records)');
        expect(element.shadowRoot.textContent).toContain('Monday');
        expect(element.shadowRoot.textContent).not.toContain('Tuesday');
        expect(firstBtn().disabled).toBe(false);
        expect(prevBtn().disabled).toBe(false);
        expect(nextBtn().disabled).toBe(true);
        expect(lastBtn().disabled).toBe(true);

        // Previous page -> back to page 1
        prevBtn().click();
        await flushPromises();
        expect(element.shadowRoot.textContent).toContain('Page 1 of 2 (18 records)');

        // Last page -> page 2
        lastBtn().click();
        await flushPromises();
        expect(element.shadowRoot.textContent).toContain('Page 2 of 2 (18 records)');

        // First page -> page 1
        firstBtn().click();
        await flushPromises();
        expect(element.shadowRoot.textContent).toContain('Page 1 of 2 (18 records)');

        // Move to page 2 and change filter -> should reset pageNumber to 1
        nextBtn().click();
        await flushPromises();
        const statusSelect = element.shadowRoot.querySelector('[data-filter="statusFilter"]');
        statusSelect.value = 'On Time';
        statusSelect.dispatchEvent(new CustomEvent('change'));
        element.shadowRoot.querySelector('[data-action="run-report"]').click();
        await flushPromises();
        expect(getAttendanceHistory).toHaveBeenLastCalledWith(
            expect.objectContaining({ statusFilter: 'On Time', pageNumber: 1 })
        );

        // Export all filtered attendance pages (multi-page fetch via pageSize: 100) using component anchor
        jest.useFakeTimers();
        const csvAnchor = element.shadowRoot.querySelector('[data-id="csvDownload"]');
        expect(csvAnchor).not.toBeNull();
        const anchorClickSpy = jest.spyOn(csvAnchor, 'click').mockImplementation(() => {});

        element.shadowRoot.querySelector('[data-action="export-csv"]').click();
        await flushPromises();

        expect(getAttendanceHistory).toHaveBeenCalledWith(
            expect.objectContaining({ pageSize: 100, pageNumber: 1 })
        );
        expect(getAttendanceHistory).toHaveBeenCalledWith(
            expect.objectContaining({ pageSize: 100, pageNumber: 2 })
        );
        expect(createdBlobs.length).toBe(1);
        expect(createdBlobs[0].options).toEqual({ type: 'text/plain' });
        expect(createdBlobs[0].parts[0]).toBe('\uFEFF');
        expect(createdBlobs[0].parts[1]).toContain('2026-12-15');
        expect(createdBlobs[0].parts[1]).toContain("'=FORMULA_TEST");
        expect(anchorClickSpy).toHaveBeenCalledTimes(1);
        expect(csvAnchor.download).toMatch(/^attendance_.*\.csv$/);
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        jest.advanceTimersByTime(3000);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-csv');
    });

    it('switches to timesheet tab, handles pagination, empty states, and export errors safely', async () => {
        sessionStorage.setItem('tsSessionToken', 'sess-rep-2');
        getAttendanceHistory.mockResolvedValue({
            records: [],
            totalRecords: 0,
            totalWorkedMinutes: 0,
            onTimeDays: 0,
            earlyOutDays: 0,
            inProgressDays: 0,
            officeDays: 0,
            homeDays: 0,
            pageNumber: 1,
            totalPages: 1,
            startDate: '2026-11-16',
            endDate: '2026-12-15'
        });

        getTimesheetReport.mockImplementation(({ pageNumber }) => {
            if (pageNumber === 2) {
                return Promise.resolve({
                    entries: [
                        {
                            id: 't02',
                            workDate: '2026-12-14',
                            taskName: 'Phase 5 Tests',
                            description: 'Added pagination coverage',
                            category: 'Testing',
                            startTime: '14:00',
                            endTime: '16:00',
                            durationMinutes: 120
                        }
                    ],
                    categoryBreakdown: [{ category: 'Testing', totalMinutes: 120, entryCount: 1 }],
                    totalRecords: 2,
                    totalMinutes: 240,
                    pageNumber: 2,
                    totalPages: 2,
                    startDate: '2026-11-16',
                    endDate: '2026-12-15'
                });
            }
            return Promise.resolve({
                entries: [
                    {
                        id: 't01',
                        workDate: '2026-12-15',
                        taskName: 'Shell UI',
                        description: 'Built sidebar navigation',
                        category: 'LWC',
                        startTime: '10:00',
                        endTime: '12:00',
                        durationMinutes: 120
                    }
                ],
                categoryBreakdown: [{ category: 'LWC', totalMinutes: 120, entryCount: 1 }],
                totalRecords: 2,
                totalMinutes: 240,
                pageNumber: 1,
                totalPages: 2,
                startDate: '2026-11-16',
                endDate: '2026-12-15'
            });
        });

        const element = createElement('c-report', { is: Report });
        document.body.appendChild(element);
        MessageContext.emit({});
        await flushPromises();

        // Empty attendance state renders clean message without pagination
        expect(element.shadowRoot.textContent).toContain('No attendance records matched the selected filters.');
        expect(element.shadowRoot.querySelector('.ts-pagination')).toBeNull();

        // Switch to Timesheet Report tab
        element.shadowRoot.querySelector('[data-tab="timesheet"]').click();
        await flushPromises();

        expect(getTimesheetReport).toHaveBeenCalledWith(
            expect.objectContaining({ sessionToken: 'sess-rep-2', pageNumber: 1, pageSize: 15 })
        );
        expect(element.shadowRoot.textContent).toContain('Category Breakdown');
        expect(element.shadowRoot.textContent).toContain('Page 1 of 2 (2 entries)');
        expect(element.shadowRoot.textContent).toContain('Shell UI');

        // Navigate Timesheet pagination to page 2
        element.shadowRoot.querySelector('[data-action="next-page"]').click();
        await flushPromises();
        expect(element.shadowRoot.textContent).toContain('Page 2 of 2 (2 entries)');
        expect(element.shadowRoot.textContent).toContain('Phase 5 Tests');

        // Category filter change resets pagination to 1
        const catFilter = element.shadowRoot.querySelector('[data-filter="categoryFilter"]');
        catFilter.value = 'Apex';
        catFilter.dispatchEvent(new CustomEvent('change'));
        element.shadowRoot.querySelector('[data-action="run-report"]').click();
        await flushPromises();
        expect(getTimesheetReport).toHaveBeenLastCalledWith(
            expect.objectContaining({ categoryFilter: 'Apex', pageNumber: 1 })
        );

        // Export timesheet CSV (queries server with current filter snapshot; does not reuse stale cache)
        jest.useFakeTimers();
        const tsBlobs = [];
        global.Blob = jest.fn((parts, options) => {
            const instance = new OriginalBlob(parts, options);
            tsBlobs.push({ parts, options, instance });
            return instance;
        });
        URL.createObjectURL = jest.fn(() => 'blob:mock-ts-csv');
        URL.revokeObjectURL = jest.fn();
        const tsAnchor = element.shadowRoot.querySelector('[data-id="csvDownload"]');
        const tsAnchorClick = jest.spyOn(tsAnchor, 'click').mockImplementation(() => {});

        getTimesheetReport.mockResolvedValueOnce({
            entries: [
                {
                    id: 't01',
                    workDate: '2026-12-15',
                    taskName: 'Shell UI',
                    description: 'Built sidebar navigation',
                    category: 'LWC',
                    startTime: '10:00',
                    endTime: '12:00',
                    durationMinutes: 120
                }
            ],
            totalRecords: 1,
            totalPages: 1,
            pageNumber: 1
        });
        // Change filter right before exporting without pressing Apply -> snapshot ensures fresh filter export
        catFilter.value = 'LWC';
        catFilter.dispatchEvent(new CustomEvent('change'));
        element.shadowRoot.querySelector('[data-action="export-csv"]').click();
        await flushPromises();
        expect(getTimesheetReport).toHaveBeenLastCalledWith(
            expect.objectContaining({ categoryFilter: 'LWC', pageSize: 100, pageNumber: 1 })
        );
        expect(tsBlobs.length).toBe(1);
        expect(tsBlobs[0].options).toEqual({ type: 'text/plain' });
        expect(tsBlobs[0].parts[0]).toBe('\uFEFF');
        expect(tsBlobs[0].parts[1]).toContain('Shell UI');
        expect(tsAnchorClick).toHaveBeenCalledTimes(1);
        expect(tsAnchor.download).toMatch(/^timesheet_.*\.csv$/);
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        jest.advanceTimersByTime(3000);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-ts-csv');

        // Explicit export-limit error when matching pages exceed safety cap (no silent truncation)
        getTimesheetReport.mockResolvedValueOnce({
            entries: [],
            totalRecords: 2050,
            totalPages: 21,
            pageNumber: 1
        });
        element.shadowRoot.querySelector('[data-action="export-csv"]').click();
        await flushPromises();
        expect(publish).toHaveBeenCalledWith(
            expect.anything(),
            TOAST_CHANNEL,
            expect.objectContaining({
                title: 'Export Failed',
                message: expect.stringContaining('2000-record limit'),
                variant: 'error'
            })
        );

        // Simulate export error on timesheet export
        getTimesheetReport.mockRejectedValueOnce({ body: { message: 'Apex query failed' } });
        element.shadowRoot.querySelector('[data-action="export-csv"]').click();
        await flushPromises();
        expect(publish).toHaveBeenCalledWith(
            expect.anything(),
            TOAST_CHANNEL,
            expect.objectContaining({ title: 'Export Failed', message: 'Apex query failed', variant: 'error' })
        );

        // Unauthorized session during report refresh clears session and notifies LMS
        getTimesheetReport.mockRejectedValueOnce({ body: { message: 'UNAUTHORIZED_SESSION: Expired' } });
        element.shadowRoot.querySelector('[data-action="run-report"]').click();
        await flushPromises();
        expect(sessionStorage.getItem('tsSessionToken')).toBeNull();
        expect(publish).toHaveBeenCalledWith(expect.anything(), MY_CHANNEL, { type: 'SESSION_EXPIRED' });
    });
});
