import { createElement } from '@lwc/engine-dom';
import EmployeeDashboard from 'c/employeeDashboard';
import getEmployeeDashboard from '@salesforce/apex/Reports.getEmployeeDashboard';
import { publish, MessageContext } from 'lightning/messageService';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';

jest.mock('@salesforce/apex/Reports.getEmployeeDashboard', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = () =>
    Array.from({ length: 6 }).reduce((p) => p.then(() => Promise.resolve()), Promise.resolve());

describe('c-employee-dashboard', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        jest.clearAllMocks();
    });

    it('renders daily metrics, discrepancy vs logged time, and quick navigation actions', async () => {
        sessionStorage.setItem('tsSessionToken', 'dash-sess-1');
        getEmployeeDashboard.mockResolvedValue({
            todayDate: '2026-12-15',
            dayOfWeek: 'Tuesday',
            firstName: 'Alice',
            fullName: 'Alice Ray',
            requiredDailyMinutes: 540,
            attendanceStatus: 'Punched In',
            punchInTime: '09:30:00',
            punchOutTime: null,
            workLocation: 'Office',
            onTime: false,
            workedMinutesToday: 240,
            remainingMinutesToday: 300,
            overtimeMinutesToday: 0,
            todayLoggedMinutes: 150,
            todayTaskCount: 1,
            attendanceVsLoggedDiffMinutes: 90,
            weeklyLoggedMinutes: 600,
            weeklyAttendanceDays: 2,
            weeklyCompletedDays: 1,
            recentTodayTasks: [
                {
                    id: 't1',
                    taskName: 'Phase 5 Shell',
                    description: 'Built sidebar navigation',
                    durationMinutes: 150,
                    startTime: '09:30',
                    endTime: '12:00',
                    category: 'LWC'
                }
            ],
            recentAttendance: [
                {
                    id: 'a1',
                    workDate: '2026-12-14',
                    punchInTime: '09:00:00',
                    punchOutTime: '18:15:00',
                    workLocation: 'Office',
                    statusLabel: 'On Time'
                }
            ]
        });

        const element = createElement('c-employee-dashboard', { is: EmployeeDashboard });
        element.employeeContext = { firstName: 'Alice' };
        const navHandler = jest.fn();
        element.addEventListener('navigatepage', navHandler);
        document.body.appendChild(element);
        await flushPromises();

        expect(getEmployeeDashboard).toHaveBeenCalledWith({ sessionToken: 'dash-sess-1' });
        const content = element.shadowRoot.textContent;
        expect(content).toContain('Welcome back, Alice');
        expect(content).toContain('Punched In');
        expect(content).toContain('4h 00m');
        expect(content).toContain('2h 30m');
        expect(content).toContain('1h 30m unlogged vs attendance');
        expect(content).toContain('Phase 5 Shell');
        expect(content).toContain('Punch Out');

        element.shadowRoot.querySelector('[data-action="quick-attendance"]').click();
        expect(navHandler).toHaveBeenCalledWith(expect.objectContaining({ detail: { page: 'attendance' } }));

        element.shadowRoot.querySelector('[data-action="quick-timesheet"]').click();
        expect(navHandler).toHaveBeenCalledWith(expect.objectContaining({ detail: { page: 'timesheet' } }));
    });

    it('handles UNAUTHORIZED_SESSION by clearing session and publishing SESSION_EXPIRED', async () => {
        sessionStorage.setItem('tsSessionToken', 'expired-dash-tok');
        getEmployeeDashboard.mockRejectedValue({ body: { message: 'UNAUTHORIZED_SESSION: Expired' } });

        const element = createElement('c-employee-dashboard', { is: EmployeeDashboard });
        document.body.appendChild(element);
        MessageContext.emit({});
        await flushPromises();

        expect(sessionStorage.getItem('tsSessionToken')).toBeNull();
        expect(publish).toHaveBeenCalledWith(expect.anything(), MY_CHANNEL, { type: 'SESSION_EXPIRED' });
    });
});
