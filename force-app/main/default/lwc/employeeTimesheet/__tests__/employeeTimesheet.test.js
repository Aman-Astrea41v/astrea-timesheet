import { createElement } from '@lwc/engine-dom';
import EmployeeTimesheet from 'c/employeeTimesheet';
import getDailyTimesheetEntries from '@salesforce/apex/Tasks.getDailyTimesheetEntries';
import createTask from '@salesforce/apex/Tasks.createTask';
import updateTask from '@salesforce/apex/Tasks.updateTask';
import getUserPunchStatus from '@salesforce/apex/Reports.getUserPunchStatus';

jest.mock('@salesforce/apex/Tasks.getDailyTimesheetEntries', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Tasks.createTask', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Tasks.updateTask', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Reports.getUserPunchStatus', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = () =>
    Array.from({ length: 6 }).reduce((p) => p.then(() => Promise.resolve()), Promise.resolve());

describe('c-employee-timesheet', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        jest.clearAllMocks();
    });

    it('enforces mandatory description on create and allows editing today entries after punch-out with zero delete button', async () => {
        sessionStorage.setItem('tsSessionToken', 'ts-sess-1');
        getUserPunchStatus.mockResolvedValue({ punchedIn: 'true', punchedOut: 'true' });
        getDailyTimesheetEntries.mockResolvedValue([
            {
                id: 'ts1',
                taskName: 'Auth Fix',
                description: 'Moved PBKDF2 outside lock',
                durationMinutes: 120,
                startTime: '10:00',
                endTime: '12:00',
                category: 'Apex',
                canEdit: true
            }
        ]);
        createTask.mockResolvedValue(true);
        updateTask.mockResolvedValue(true);

        const element = createElement('c-employee-timesheet', { is: EmployeeTimesheet });
        document.body.appendChild(element);
        await flushPromises();

        expect(element.shadowRoot.textContent).toContain('Punched Out');
        expect(element.shadowRoot.textContent).toContain('editable after punch-out');
        expect(element.shadowRoot.querySelector('[data-action="delete-entry"]')).toBeNull();

        // Create flow blocks blank description client-side before Apex call
        element.shadowRoot.querySelector('[data-action="new-entry"]').click();
        await flushPromises();
        const titleInput = element.shadowRoot.querySelector('[data-form-field="taskName"]');
        titleInput.value = 'Write Tests';
        titleInput.dispatchEvent(new CustomEvent('change'));
        await flushPromises();

        element.shadowRoot.querySelector('[data-action="save-entry"]').click();
        await flushPromises();
        expect(element.shadowRoot.textContent).toContain('Work description is mandatory.');
        expect(createTask).not.toHaveBeenCalled();

        const descInput = element.shadowRoot.querySelector('[data-form-field="description"]');
        descInput.value = 'Added LWC Jest suites';
        descInput.dispatchEvent(new CustomEvent('change'));
        await flushPromises();

        element.shadowRoot.querySelector('[data-action="save-entry"]').click();
        await flushPromises();
        expect(createTask).toHaveBeenCalledWith(
            expect.objectContaining({
                sessionToken: 'ts-sess-1',
                taskName: 'Write Tests',
                taskDescription: 'Added LWC Jest suites',
                Duration: 60
            })
        );

        // Edit existing today entry after punch-out
        element.shadowRoot.querySelector('[data-action="edit-entry"]').click();
        await flushPromises();
        const editDesc = element.shadowRoot.querySelector('[data-form-field="description"]');
        editDesc.value = 'Updated post punch-out';
        editDesc.dispatchEvent(new CustomEvent('change'));
        await flushPromises();

        element.shadowRoot.querySelector('[data-action="save-entry"]').click();
        await flushPromises();
        expect(updateTask).toHaveBeenCalledWith(
            expect.objectContaining({
                sessionToken: 'ts-sess-1',
                taskId: 'ts1',
                taskDescription: 'Updated post punch-out'
            })
        );
    });

    it('locks add and edit when browsing previous dates', async () => {
        sessionStorage.setItem('tsSessionToken', 'ts-sess-2');
        getUserPunchStatus.mockResolvedValue({ punchedIn: 'true', punchedOut: 'false' });
        getDailyTimesheetEntries.mockResolvedValue([
            {
                id: 'ts-old',
                taskName: 'Old Task',
                description: 'Yesterday work',
                durationMinutes: 60,
                startTime: '10:00',
                endTime: '11:00',
                category: 'Apex',
                canEdit: false
            }
        ]);

        const element = createElement('c-employee-timesheet', { is: EmployeeTimesheet });
        document.body.appendChild(element);
        await flushPromises();

        element.shadowRoot.querySelector('[data-action="prev-day"]').click();
        await flushPromises();

        expect(element.shadowRoot.textContent).toContain('Past dates are read-only');
        expect(element.shadowRoot.querySelector('[data-action="new-entry"]').disabled).toBe(true);
        expect(element.shadowRoot.querySelector('[data-action="edit-entry"]')).toBeNull();
    });
});
