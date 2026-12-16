import {
    getSessionToken,
    showAlert,
    msToTime,
    getTodayIST,
    getTimeIST,
    isUnauthorizedError,
    handleSessionExpired
} from 'c/utils';
import { LightningElement, track, wire } from 'lwc';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';
import { subscribe, unsubscribe, MessageContext } from 'lightning/messageService';
import getAllTasks from '@salesforce/apex/Tasks.getAllTasks';
import createTask from '@salesforce/apex/Tasks.createTask';
import updateTask from '@salesforce/apex/Tasks.updateTask';
import deleteTask from '@salesforce/apex/Tasks.deleteTask';
import getUserPunchStatus from '@salesforce/apex/Reports.getUserPunchStatus';
import getDailyTotal from '@salesforce/apex/Reports.getDailyTotal';

export default class TaskBar extends LightningElement {
    @track today;
    selectedDate;
    subscription;
    formattedDuration = '';
    Modalhours = 0;
    Modalminutes = 0;
    punchInTime;
    punchOutTime;
    isEdit;
    isPunchedIn = false;
    isLoading = false;
    showOtherCategoryText = false;
    isToday = false;
    isNotTomorrow = false;
    workingHours;
    limitDailyTotal = 0;

    @track tasks = [];
    @track newTask = {
        title: '',
        duration: 0,
        startTime: '--:--',
        endTime: '--:--',
        description: '',
        category: 'Salesforce Admin',
        otherCategory: ''
    };
    showTaskForm = false;

    @track statusPanel = {
        class: 'status-panel',
        indicator: '',
        text: '',
        workType: '',
        punchTime: '',
        dailyTotal: ''
    };

    @wire(MessageContext)
    messageContext;

    async connectedCallback() {
        try {
            const sessionToken = getSessionToken();
            if (!sessionToken) {
                handleSessionExpired(this);
                return;
            }

            this.today = getTodayIST();
            this.isLoading = true;
            await this.getTodaysTask();

            if (!this.subscription) {
                this.subscription = subscribe(this.messageContext, MY_CHANNEL, (message) => {
                    this.handleMessage(message);
                });
            }

            const specificDate = getTodayIST();
            let dailyTotal = await getDailyTotal({ sessionToken, specificDate });
            dailyTotal = dailyTotal == null ? this.formatDuration(0) : this.formatDuration(dailyTotal);

            const reportData = await getUserPunchStatus({ sessionToken, specificDate });
            this.punchInTime = reportData?.punchInTime ? reportData.punchInTime.split('.')[0] : '';

            if (reportData.punchedIn === 'true' && reportData.punchedOut === 'false') {
                this.isPunchedIn = true;
                const [h, m] = this.punchInTime.replace('Z', '').split(':').map(Number);
                const systemTime = getTimeIST();
                const [ch, cm] = systemTime.split(':').map(Number);
                const diffMins = Math.floor(ch * 60 + cm - (h * 60 + m));

                this.workingHours =
                    diffMins <= 0 ? '0 H 0 M' : `${Math.floor(diffMins / 60)} H ${diffMins % 60} M`;

                this.statusPanel = {
                    class: 'status-panel status-active',
                    indicator: 'Active',
                    text: 'Currently Working',
                    workType: reportData.workMode,
                    punchTime:
                        'Started : ' +
                        this.punchInTime.split(':')[0] +
                        ' : ' +
                        this.punchInTime.split(':')[1],
                    dailyTotal
                };
            } else if (reportData.punchedIn === 'false' && reportData.punchedOut === 'false') {
                this.workingHours = this.formatDuration(0);
                this.isPunchedIn = false;
                this.statusPanel = {
                    class: 'status-panel status-pending',
                    indicator: 'Inactive',
                    text: 'Not Started',
                    workType: 'Please punch in to begin',
                    punchTime: '',
                    dailyTotal: '0 H 0 M'
                };
            } else {
                this.isPunchedIn = false;
                this.punchOutTime = reportData?.punchOutTime
                    ? reportData.punchOutTime.split('.')[0]
                    : '';
                this.statusPanel = {
                    class: 'status-panel status-inactive',
                    indicator: 'Completed',
                    text: 'Day Completed',
                    workType: reportData.workMode,
                    punchTime:
                        'Ended : ' +
                        this.punchOutTime.split(':')[0] +
                        ' : ' +
                        this.punchOutTime.split(':')[1],
                    dailyTotal
                };

                const [sh, sm] = this.punchInTime.split(':').map(Number);
                const [eh, em] = this.punchOutTime.split(':').map(Number);
                const workingMinutes = Math.floor(eh * 60 + em - (sh * 60 + sm));
                this.workingHours = this.formatDuration(Math.max(0, workingMinutes));
            }
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            }
        } finally {
            this.isLoading = false;
        }
    }

    disconnectedCallback() {
        if (this.subscription) {
            unsubscribe(this.subscription);
            this.subscription = null;
        }
    }

    async updateTask() {
        try {
            this.isLoading = true;
            await this.filterTaskByDate({ target: { value: null } });
            this.tasks = this.tasks.map((task) => ({
                ...task,
                formatTitle: task.title
                    ? task.title.length > 15
                        ? task.title.substring(0, 15) + '...'
                        : task.title
                    : '',
                formatDescription: task.description
                    ? task.description.length > 40
                        ? task.description.substring(0, 40) + '...'
                        : task.description
                    : '',
                formattedDuration: this.formatDuration(task.duration)
            }));

            const sessionToken = getSessionToken();
            if (!sessionToken) {
                handleSessionExpired(this);
                return;
            }
            const dailyTotal = await getDailyTotal({ sessionToken, specificDate: this.selectedDate });
            this.statusPanel.dailyTotal =
                dailyTotal == null ? this.formatDuration(0) : this.formatDuration(dailyTotal);
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            }
        } finally {
            this.isLoading = false;
        }
    }

    handleMessage(message) {
        if (message.type === 'PUNCHIN') {
            this.isPunchedIn = true;
            this.punchInTime = getTimeIST().slice(0, 5);
            this.statusPanel = {
                class: 'status-panel status-active',
                indicator: 'Active',
                text: 'Currently Working',
                workType: message.workMode === 'Home' ? 'Work from Home' : 'Work from Office',
                punchTime: 'Started : ' + this.punchInTime,
                dailyTotal: '0 H 0 M'
            };
        } else if (message.type === 'PUNCHOUT') {
            this.isPunchedIn = false;
            this.punchOutTime = getTimeIST().slice(0, 5);
            this.statusPanel = {
                class: 'status-panel status-inactive',
                indicator: 'Complete',
                text: 'Day Completed',
                workType: message.workMode === 'Home' ? 'Work from Home' : 'Work from Office',
                punchTime: 'Ended : ' + this.punchOutTime,
                dailyTotal: this.statusPanel.dailyTotal
            };

            const [sh, sm] = (this.punchInTime || '0:0').split(':').map(Number);
            const [eh, em] = (this.punchOutTime || '0:0').split(':').map(Number);
            let workingMinutes = Math.floor(eh * 60 + em - (sh * 60 + sm));
            if (workingMinutes < 0 || Number.isNaN(workingMinutes)) {
                workingMinutes = 0;
            }
            this.workingHours = this.formatDuration(workingMinutes);
        }
    }

    formatDuration(duration) {
        const hours = Math.floor(duration / 60);
        const minutes = duration % 60;
        return `${hours} H ${minutes} M`;
    }

    mapTasks(tasks) {
        return (tasks || []).map((task) => ({
            id: task.Id,
            title: task.timesheetastrea__Task__c,
            duration: Number(task.timesheetastrea__Time__c),
            startTime: msToTime(task.timesheetastrea__StartTime__c),
            endTime: msToTime(task.timesheetastrea__EndTime__c),
            formattedDuration: this.formatDuration(Number(task.timesheetastrea__Time__c)),
            description: task.timesheetastrea__Comment__c,
            category: task.timesheetastrea__Category__c,
            formatDescription: task.timesheetastrea__Comment__c
                ? task.timesheetastrea__Comment__c.length > 40
                    ? task.timesheetastrea__Comment__c.substring(0, 40) + '...'
                    : task.timesheetastrea__Comment__c
                : '',
            formatTitle: task.timesheetastrea__Task__c
                ? task.timesheetastrea__Task__c.length > 15
                    ? task.timesheetastrea__Task__c.substring(0, 15) + '...'
                    : task.timesheetastrea__Task__c
                : ''
        }));
    }

    async getTodaysTask() {
        try {
            this.isLoading = true;
            const sessionToken = getSessionToken();
            if (!sessionToken) {
                handleSessionExpired(this);
                return;
            }
            const today = getTodayIST();
            this.selectedDate = today;
            this.isToday = this.selectedDate === this.today;
            this.isNotTomorrow = this.selectedDate === this.today;
            const dateInput = this.template.querySelector('.filter-date-task');
            if (dateInput) {
                dateInput.value = today;
            }

            const dailyTotal = await getDailyTotal({ sessionToken, specificDate: today });
            this.statusPanel.dailyTotal =
                dailyTotal == null ? this.formatDuration(0) : this.formatDuration(dailyTotal);

            const tasks = await getAllTasks({ sessionToken, specificDate: today });
            this.tasks = this.mapTasks(tasks);
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            }
        } finally {
            this.isLoading = false;
        }
    }

    async filterTaskByDate(event) {
        try {
            this.isLoading = true;
            const sessionToken = getSessionToken();
            if (!sessionToken) {
                handleSessionExpired(this);
                return;
            }
            if (this.selectedDate !== event.target.value) {
                this.selectedDate = event.target.value == null ? this.selectedDate : event.target.value;
                this.isToday = this.selectedDate === this.today;
                this.isNotTomorrow = this.selectedDate === this.today;
                const tasks = await getAllTasks({ sessionToken, specificDate: this.selectedDate });
                this.tasks = this.mapTasks(tasks);
                const dailyTotal = await getDailyTotal({
                    sessionToken,
                    specificDate: this.selectedDate
                });
                this.statusPanel.dailyTotal =
                    dailyTotal == null ? this.formatDuration(0) : this.formatDuration(dailyTotal);
            }
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            }
        } finally {
            this.isLoading = false;
        }
    }

    async increaseDate() {
        const date = new Date(`${this.selectedDate}T12:00:00+05:30`);
        date.setDate(date.getDate() + 1);
        const newDate = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(date);
        this.selectedDate = null;
        await this.filterTaskByDate({ target: { value: newDate } });
        const inputDate = this.template.querySelector('.filter-date-task');
        if (inputDate) inputDate.value = newDate;
    }

    async decreaseDate() {
        const date = new Date(`${this.selectedDate}T12:00:00+05:30`);
        date.setDate(date.getDate() - 1);
        const newDate = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(date);
        this.selectedDate = null;
        await this.filterTaskByDate({ target: { value: newDate } });
        const inputDate = this.template.querySelector('.filter-date-task');
        if (inputDate) inputDate.value = newDate;
    }

    get modalTitle() {
        return this.isEdit ? 'Edit Task' : 'New Task';
    }

    get allowSaveTask() {
        return (
            !this.newTask.title ||
            this.newTask.startTime === '--:--' ||
            this.newTask.endTime === '--:--' ||
            (!(this.Modalhours > 0) && !(this.Modalminutes > 0))
        );
    }

    editTask(event) {
        if (this.isToday) {
            this.showTaskForm = true;
            this.tasks.forEach((task) => {
                if (task.id === event.target.dataset.id) {
                    this.newTask = { ...task };
                }
            });
            this.Modalhours = parseInt(this.newTask.duration / 60, 10);
            this.Modalminutes = parseInt(this.newTask.duration % 60, 10);
            const formatDailyTotal = this.formatInMinutes(this.statusPanel.dailyTotal, 0);
            this.limitDailyTotal = formatDailyTotal - this.newTask.duration;
            this.isEdit = true;
        } else {
            showAlert(this, 'Error', 'You can not edit task of previous day', 'error');
        }
    }

    async deleteTask(event) {
        try {
            this.isLoading = true;
            const sessionToken = getSessionToken();
            if (!sessionToken) {
                handleSessionExpired(this);
                return;
            }
            const taskId = event.target.dataset.id;
            const response = await deleteTask({ sessionToken, taskId });
            if (response) {
                showAlert(this, 'Success', 'Task Deleted Successfully', 'success');
            } else {
                showAlert(this, 'Error', 'Error deleting Task', 'error');
            }
            await this.updateTask();
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                showAlert(this, 'Error', 'Error deleting Task', 'error');
            }
        } finally {
            this.isLoading = false;
        }
    }

    updateTaskTimes(event) {
        if (event.target.dataset.id === 'taskHours') {
            this.Modalhours = parseInt(event.target.value, 10) || 0;
        } else {
            this.Modalminutes = parseInt(event.target.value, 10) || 0;
        }

        if (this.newTask.startTime !== '--:--') {
            const [hh, mm] = this.newTask.startTime.split(':');
            const startTimeInMS = hh * 60 * 60 * 1000 + mm * 60 * 1000;
            const durationInMS = this.Modalhours * 60 * 60 * 1000 + this.Modalminutes * 60 * 1000;
            this.newTask.endTime = msToTime(startTimeInMS + durationInMS);
        }
    }

    openTaskForm() {
        this.showTaskForm = true;
        this.isEdit = false;
        this.newTask = {
            title: '',
            duration: 0,
            startTime: '--:--',
            endTime: '--:--',
            description: '',
            category: 'Salesforce Admin',
            otherCategory: ''
        };
    }

    closeTaskForm() {
        this.Modalhours = 0;
        this.Modalminutes = 0;
        this.newTask = {
            title: '',
            duration: 0,
            startTime: '--:--',
            endTime: '--:--',
            description: '',
            category: 'Salesforce Admin',
            otherCategory: ''
        };
        this.showTaskForm = false;
    }

    handleTitleChange(event) {
        this.newTask.title = event.target.value;
    }

    handleDescChange(event) {
        this.newTask.description = event.target.value;
    }

    handleCategoryChange(event) {
        this.newTask.category = event.target.value;
        this.showOtherCategoryText = event.target.value === 'Others';
    }

    updateStartTime(event) {
        this.newTask.startTime = event.target.value;
        const [hh, mm] = this.newTask.startTime.split(':');
        const startTimeInMS = hh * 60 * 60 * 1000 + mm * 60 * 1000;
        const durationInMS = this.Modalhours * 60 * 60 * 1000 + this.Modalminutes * 60 * 1000;
        this.newTask.endTime = msToTime(startTimeInMS + durationInMS);
    }

    updateEndTime(event) {
        this.newTask.endTime = event.target.value;
    }

    handleOtherCategory(event) {
        this.newTask.otherCategory = event.target.value;
    }

    get taskButtonTitle() {
        return !this.isPunchedIn ? 'Punch In to Add Task' : 'Add Task';
    }

    get disableTaskButton() {
        return !this.isPunchedIn || this.selectedDate !== this.today;
    }

    get hoursOptions() {
        return Array.from({ length: 10 }, (_, i) => ({
            value: i,
            label: `${i} Hours`,
            selected: i === this.Modalhours
        }));
    }

    get editIconClass() {
        return this.isToday ? 'icon edit-icon edit-btn' : 'disable-icon';
    }

    get categoryOptions() {
        return [
            { label: 'Salesforce Admin', value: 'Salesforce Admin', selected: this.newTask.category === 'Salesforce Admin' },
            { label: 'Apex', value: 'Apex', selected: this.newTask.category === 'Apex' },
            { label: 'LWC', value: 'LWC', selected: this.newTask.category === 'LWC' },
            { label: 'Aura', value: 'Aura', selected: this.newTask.category === 'Aura' },
            { label: 'Integration', value: 'Integration', selected: this.newTask.category === 'Integration' },
            { label: 'Agentforce', value: 'Agentforce', selected: this.newTask.category === 'Agentforce' },
            { label: 'Service Cloud', value: 'Service Cloud', selected: this.newTask.category === 'Service Cloud' },
            { label: 'Others', value: 'Others', selected: this.newTask.category === 'Others' }
        ];
    }

    get minutesOptions() {
        return Array.from({ length: 60 }, (_, i) => ({
            value: i,
            label: `${i} Minutes`,
            selected: i === this.Modalminutes
        }));
    }

    formatInMinutes(time, updateTime) {
        const [hour, , min] = time.split(' ').map(Number);
        return hour * 60 + min + updateTime;
    }

    async saveTask() {
        try {
            this.isLoading = true;
            const sessionToken = getSessionToken();
            if (!sessionToken) {
                handleSessionExpired(this);
                return;
            }
            this.newTask.duration = parseInt(this.Modalhours, 10) * 60 + parseInt(this.Modalminutes, 10);

            if (this.isEdit) {
                if (this.limitDailyTotal + this.newTask.duration >= 720) {
                    showAlert(this, 'Error', 'You can not add more than 12 hours of task in a day', 'error');
                    return;
                }
                const response = await updateTask({
                    sessionToken,
                    taskId: this.newTask.id,
                    taskName: this.newTask.title,
                    taskDescription: this.newTask.description,
                    Duration: this.newTask.duration,
                    startTime: this.newTask.startTime,
                    endTime: this.newTask.endTime,
                    category: this.newTask.category,
                    otherCategory: this.newTask.otherCategory
                });
                if (response) {
                    showAlert(this, 'Success', 'Task Updated Successfully', 'success');
                } else {
                    showAlert(this, 'Error', 'Error updating Task', 'error');
                }
            } else {
                if (this.formatInMinutes(this.statusPanel.dailyTotal, this.newTask.duration) >= 720) {
                    showAlert(this, 'Error', 'You can not add more than 12 hours of task in a day', 'error');
                    return;
                }
                const response = await createTask({
                    sessionToken,
                    specificDate: getTodayIST(),
                    taskName: this.newTask.title,
                    taskDescription: this.newTask.description,
                    Duration: this.newTask.duration,
                    startTime: this.newTask.startTime,
                    endTime: this.newTask.endTime,
                    category: this.newTask.category,
                    otherCategory: this.newTask.otherCategory
                });
                if (response) {
                    showAlert(this, 'Success', 'Task Added Successfully', 'success');
                }
            }
            await this.updateTask();
            this.closeTaskForm();
            this.showOtherCategoryText = false;
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                showAlert(this, 'Error', 'Error adding Task', 'error');
            }
            this.closeTaskForm();
        } finally {
            this.isLoading = false;
        }
    }
}
