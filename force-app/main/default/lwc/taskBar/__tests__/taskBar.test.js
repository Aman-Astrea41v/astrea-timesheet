import { createElement } from '@lwc/engine-dom';
import TaskBar from 'c/taskBar';
import getAllTasks from '@salesforce/apex/Tasks.getAllTasks';
import createTask from '@salesforce/apex/Tasks.createTask';
import getUserPunchStatus from '@salesforce/apex/Reports.getUserPunchStatus';
import getDailyTotal from '@salesforce/apex/Reports.getDailyTotal';

jest.mock('@salesforce/apex/Tasks.getAllTasks', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Tasks.createTask', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Tasks.updateTask', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Tasks.deleteTask', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Reports.getUserPunchStatus', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Reports.getDailyTotal', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = async () => {
    for (let i = 0; i < 10; i++) {
        await Promise.resolve();
    }
};

describe('c-task-bar', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        jest.clearAllMocks();
    });

    it('renders tasks using namespaced fields and creates task with sessionToken', async () => {
        sessionStorage.setItem('tsSessionToken', 'sess-task-1');
        getDailyTotal.mockResolvedValue(60);
        getAllTasks.mockResolvedValue([
            {
                Id: 't01',
                timesheetastrea__Task__c: 'Implement Auth',
                timesheetastrea__Time__c: '60',
                timesheetastrea__StartTime__c: 36000000,
                timesheetastrea__EndTime__c: 39600000,
                timesheetastrea__Comment__c: 'PBKDF2 work',
                timesheetastrea__Category__c: 'Apex'
            }
        ]);
        getUserPunchStatus.mockResolvedValue({
            punchedIn: 'true',
            punchedOut: 'false',
            punchInTime: '09:30:00.000Z',
            punchOutTime: '',
            workMode: 'Office'
        });
        createTask.mockResolvedValue(true);

        const element = createElement('c-task-bar', { is: TaskBar });
        document.body.appendChild(element);
        await flushPromises();

        const rows = element.shadowRoot.querySelectorAll('tbody tr');
        expect(rows.length).toBe(1);
        expect(rows[0].textContent).toContain('Implement Auth');

        const addBtn = element.shadowRoot.querySelector('.btn-success');
        expect(addBtn.disabled).toBe(false);
        addBtn.click();
        await flushPromises();

        const titleInput = element.shadowRoot.querySelector('input[placeholder="Enter task title"]');
        const hoursSelect = element.shadowRoot.querySelector('select[data-id="taskHours"]');
        const fromInput = element.shadowRoot.querySelector('input[name="startTime"]');

        titleInput.value = 'New Work';
        titleInput.dispatchEvent(new CustomEvent('change'));
        hoursSelect.value = '1';
        hoursSelect.dispatchEvent(new CustomEvent('change'));
        fromInput.value = '11:00';
        fromInput.dispatchEvent(new CustomEvent('change'));
        await flushPromises();

        element.shadowRoot.querySelector('.modal-footer .btn-primary').click();
        await flushPromises();

        expect(createTask).toHaveBeenCalledWith(
            expect.objectContaining({
                sessionToken: 'sess-task-1',
                taskName: 'New Work',
                Duration: 60
            })
        );
    });
});
