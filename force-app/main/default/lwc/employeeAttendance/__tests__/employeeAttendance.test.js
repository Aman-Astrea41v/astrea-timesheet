import { createElement } from '@lwc/engine-dom';
import EmployeeAttendance from 'c/employeeAttendance';
import getEmployeeDashboard from '@salesforce/apex/Reports.getEmployeeDashboard';
import getAttendanceHistory from '@salesforce/apex/Reports.getAttendanceHistory';
import punchInUserApex from '@salesforce/apex/Reports.punchInUserApex';
import punchOutUserApex from '@salesforce/apex/Reports.punchOutUserApex';

jest.mock('@salesforce/apex/Reports.getEmployeeDashboard', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Reports.getAttendanceHistory', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Reports.punchInUserApex', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Reports.punchOutUserApex', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/DriveIntegration.uploadPunchInImage', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = () =>
    Array.from({ length: 8 }).reduce((p) => p.then(() => Promise.resolve()), Promise.resolve());

describe('c-employee-attendance', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        jest.clearAllMocks();
        jest.useRealTimers();
    });

    it('runs photo verification for punch-in and fetches paginated read-only history', async () => {
        sessionStorage.setItem('tsSessionToken', 'att-sess-1');
        getEmployeeDashboard.mockResolvedValue({
            attendanceStatus: 'Not Punched In',
            requiredDailyMinutes: 540,
            workedMinutesToday: 0
        });
        getAttendanceHistory.mockResolvedValue({
            records: [
                {
                    id: 'rec1',
                    workDate: '2026-12-14',
                    dayName: 'Monday',
                    punchInTime: '09:00:00',
                    punchOutTime: '18:30:00',
                    workedMinutes: 570,
                    dailyLoggedMinutes: 480,
                    workLocation: 'Office',
                    statusLabel: 'On Time'
                }
            ],
            totalRecords: 12,
            pageNumber: 1,
            totalPages: 2,
            onTimeDays: 10,
            earlyOutDays: 2
        });
        punchInUserApex.mockResolvedValue(true);

        const element = createElement('c-employee-attendance', { is: EmployeeAttendance });
        document.body.appendChild(element);
        await flushPromises();

        expect(element.shadowRoot.textContent).toContain('Not Punched In');
        expect(element.shadowRoot.textContent).toContain('Page 1 of 2');
        expect(element.shadowRoot.querySelector('[data-action="delete-attendance"]')).toBeNull();

        const modeSelect = element.shadowRoot.querySelector('[data-field="workMode"]');
        modeSelect.value = 'Home';
        modeSelect.dispatchEvent(new CustomEvent('change'));
        await flushPromises();

        element.shadowRoot.querySelector('[data-action="punch-in"]').click();
        await flushPromises();

        const vc = element.shadowRoot.querySelector('c-video-capture');
        expect(vc).not.toBeNull();
        expect(vc.punchstatus).toBe('punchin');

        vc.dispatchEvent(new CustomEvent('captured', { detail: { success: true, punchstatus: 'punchin' } }));
        await flushPromises();

        expect(punchInUserApex).toHaveBeenCalledWith(
            expect.objectContaining({
                sessionToken: 'att-sess-1',
                workMode: 'Home'
            })
        );

        element.shadowRoot.querySelector('[data-action="next-page"]').click();
        await flushPromises();
        expect(getAttendanceHistory).toHaveBeenLastCalledWith(
            expect.objectContaining({
                sessionToken: 'att-sess-1',
                pageNumber: 2
            })
        );
    });

    it('shows early punch-out confirmation before camera when worked hours are under 9 hours', async () => {
        sessionStorage.setItem('tsSessionToken', 'att-sess-2');
        const now = new Date();
        const istTime = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false });
        getEmployeeDashboard.mockResolvedValue({
            attendanceStatus: 'Punched In',
            punchInTime: istTime,
            workLocation: 'Office',
            requiredDailyMinutes: 540,
            workedMinutesToday: 5,
            punchInEpochMs: Date.now() - 300000,
            serverNowEpochMs: Date.now()
        });
        getAttendanceHistory.mockResolvedValue({ records: [], totalRecords: 0, pageNumber: 1, totalPages: 1 });
        punchOutUserApex.mockResolvedValue(true);

        const element = createElement('c-employee-attendance', { is: EmployeeAttendance });
        document.body.appendChild(element);
        await flushPromises();

        element.shadowRoot.querySelector('[data-action="punch-out"]').click();
        await flushPromises();

        expect(element.shadowRoot.textContent).toContain('Confirm Early Punch Out');
        element.shadowRoot.querySelector('[data-action="confirm-early-punch-out"]').click();
        await flushPromises();

        const vc = element.shadowRoot.querySelector('c-video-capture');
        expect(vc).not.toBeNull();
        vc.dispatchEvent(new CustomEvent('captured', { detail: { success: true, punchstatus: 'punchout' } }));
        await flushPromises();

        expect(punchOutUserApex).toHaveBeenCalledWith(
            expect.objectContaining({
                sessionToken: 'att-sess-2',
                status: false,
                notifyEarlyPunchOut: true
            })
        );
    });
});
