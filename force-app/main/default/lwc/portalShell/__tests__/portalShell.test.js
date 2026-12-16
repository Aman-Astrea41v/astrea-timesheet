import { createElement } from '@lwc/engine-dom';
import PortalShell from 'c/portalShell';
import logoutApex from '@salesforce/apex/AuthController.logout';

jest.mock('@salesforce/apex/AuthController.logout', () => ({ default: jest.fn() }), { virtual: true });
jest.mock(
    '@salesforce/apex/Reports.getEmployeeDashboard',
    () => ({ default: jest.fn().mockResolvedValue({}) }),
    { virtual: true }
);
jest.mock(
    '@salesforce/apex/Reports.getAttendanceHistory',
    () => ({ default: jest.fn().mockResolvedValue({ records: [], totalRecords: 0, totalPages: 1 }) }),
    { virtual: true }
);
jest.mock(
    '@salesforce/apex/Tasks.getDailyTimesheetEntries',
    () => ({ default: jest.fn().mockResolvedValue([]) }),
    { virtual: true }
);
jest.mock(
    '@salesforce/apex/Reports.getUserPunchStatus',
    () => ({ default: jest.fn().mockResolvedValue({ punchedIn: 'false', punchedOut: 'false' }) }),
    { virtual: true }
);
jest.mock(
    '@salesforce/apex/Tasks.getTimesheetReport',
    () => ({ default: jest.fn().mockResolvedValue({ entries: [], categoryBreakdown: [], totalPages: 1 }) }),
    { virtual: true }
);
jest.mock(
    '@salesforce/apex/Users.getMyProfile',
    () => ({ default: jest.fn().mockResolvedValue({ email: 'alice@astreait.com' }) }),
    { virtual: true }
);
jest.mock(
    '@salesforce/apex/ExternalAPICalls.getStatesByCountry',
    () => ({ default: jest.fn().mockResolvedValue([]) }),
    { virtual: true }
);
jest.mock(
    '@salesforce/apex/ExternalAPICalls.getCityByState',
    () => ({ default: jest.fn().mockResolvedValue([]) }),
    { virtual: true }
);

const flushPromises = () =>
    Array.from({ length: 6 }).reduce((p) => p.then(() => Promise.resolve()), Promise.resolve());

describe('c-portal-shell', () => {
    beforeEach(() => {
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1280 });
    });

    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        jest.clearAllMocks();
    });

    it('renders exactly five employee portal nav items and switches active workspace views', async () => {
        sessionStorage.setItem('tsSessionToken', 'shell-tok-1');
        const element = createElement('c-portal-shell', { is: PortalShell });
        element.employeeContext = {
            firstName: 'Alice',
            lastName: 'Ray',
            role: 'Team Lead',
            isTeamLead: true
        };
        document.body.appendChild(element);
        await flushPromises();

        const navButtons = element.shadowRoot.querySelectorAll('.ts-nav-item');
        expect(navButtons.length).toBe(5);
        expect(Array.from(navButtons).map((b) => b.dataset.navId)).toEqual([
            'dashboard',
            'attendance',
            'timesheet',
            'reports',
            'profile'
        ]);
        expect(element.shadowRoot.textContent).not.toContain('Assigned Tasks');
        expect(element.shadowRoot.textContent).not.toContain('Resources');
        expect(element.shadowRoot.querySelector('c-employee-dashboard')).not.toBeNull();
        expect(element.shadowRoot.querySelector('.ts-user-role').textContent).toBe('Team Lead');

        element.shadowRoot.querySelector('[data-nav-id="attendance"]').click();
        await flushPromises();
        expect(element.shadowRoot.querySelector('c-employee-attendance')).not.toBeNull();
        expect(element.shadowRoot.querySelector('c-employee-dashboard')).toBeNull();

        element.shadowRoot.querySelector('[data-nav-id="timesheet"]').click();
        await flushPromises();
        expect(element.shadowRoot.querySelector('c-employee-timesheet')).not.toBeNull();

        element.shadowRoot.querySelector('[data-nav-id="reports"]').click();
        await flushPromises();
        expect(element.shadowRoot.querySelector('c-report')).not.toBeNull();

        element.shadowRoot.querySelector('[data-nav-id="profile"]').click();
        await flushPromises();
        expect(element.shadowRoot.querySelector('c-profile')).not.toBeNull();
    });

    it('supports sidebar collapse tooltips, keyboard navigation, and server logout', async () => {
        sessionStorage.setItem('tsSessionToken', 'shell-tok-2');
        logoutApex.mockResolvedValue(true);

        const element = createElement('c-portal-shell', { is: PortalShell });
        element.employeeContext = { name: 'Bob Singh', role: 'Employee' };
        const logoutHandler = jest.fn();
        element.addEventListener('logout', logoutHandler);
        document.body.appendChild(element);
        await flushPromises();

        const toggleBtn = element.shadowRoot.querySelector('[data-action="toggle-sidebar"]');
        toggleBtn.click();
        await flushPromises();
        expect(element.shadowRoot.querySelector('.ts-shell').classList.contains('ts-shell-collapsed')).toBe(true);
        const firstNav = element.shadowRoot.querySelector('[data-nav-id="dashboard"]');
        expect(firstNav.title).toBe('Dashboard');

        const navList = element.shadowRoot.querySelector('.ts-nav-list');
        navList.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        await flushPromises();

        element.shadowRoot.querySelector('[data-action="logout"]').click();
        await flushPromises();

        expect(logoutApex).toHaveBeenCalledWith({ sessionToken: 'shell-tok-2' });
        expect(sessionStorage.getItem('tsSessionToken')).toBeNull();
        expect(logoutHandler).toHaveBeenCalledTimes(1);
    });
});
