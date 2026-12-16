import { createElement } from '@lwc/engine-dom';
import Profile from 'c/profile';
import getMyProfile from '@salesforce/apex/Users.getMyProfile';
import updateMyProfile from '@salesforce/apex/Users.updateMyProfile';
import changeOwnPassword from '@salesforce/apex/AuthController.changeOwnPassword';
import getStatesByCountry from '@salesforce/apex/ExternalAPICalls.getStatesByCountry';
import getCityByState from '@salesforce/apex/ExternalAPICalls.getCityByState';

jest.mock('@salesforce/apex/Users.getMyProfile', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Users.updateMyProfile', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/AuthController.changeOwnPassword', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/ExternalAPICalls.getStatesByCountry', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/ExternalAPICalls.getCityByState', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = () =>
    Array.from({ length: 6 }).reduce((p) => p.then(() => Promise.resolve()), Promise.resolve());

describe('c-profile', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        jest.clearAllMocks();
    });

    it('loads profile DTO, falls back cleanly if address API fails, and saves profile', async () => {
        sessionStorage.setItem('tsSessionToken', 'sess-prof-1');
        getMyProfile.mockResolvedValue({
            employeeNumber: 101,
            batch: 2026,
            role: 'Employee',
            firstName: 'Priya',
            lastName: 'Verma',
            fullName: 'Priya Verma',
            email: 'priya.verma@astreait.com',
            collegeName: 'AIT',
            phone: '9876543210',
            street: 'Sector 62',
            city: 'Noida',
            stateCode: 'UP',
            countryCode: 'IN',
            stateName: 'Uttar Pradesh',
            postalCode: '201301'
        });
        getStatesByCountry.mockRejectedValue(new Error('External lookup offline'));
        getCityByState.mockResolvedValue([]);
        updateMyProfile.mockResolvedValue(true);

        const element = createElement('c-profile', { is: Profile });
        document.body.appendChild(element);
        await flushPromises();

        expect(getMyProfile).toHaveBeenCalledWith({ sessionToken: 'sess-prof-1' });
        expect(element.shadowRoot.textContent).toContain('Directory lookup offline');

        const editBtn = element.shadowRoot.querySelector('.btn-primary');
        editBtn.click();
        await flushPromises();

        editBtn.click();
        await flushPromises();

        expect(updateMyProfile).toHaveBeenCalledWith({
            sessionToken: 'sess-prof-1',
            address: {
                street: 'Sector 62',
                city: 'Noida',
                state: 'UP',
                postalCode: '201301'
            },
            collegeName: 'AIT',
            phone: '9876543210'
        });
    });

    it('validates 15+ char password policy and revokes client session after password change', async () => {
        sessionStorage.setItem('tsSessionToken', 'sess-prof-2');
        getMyProfile.mockResolvedValue({
            firstName: 'Priya',
            lastName: 'Verma',
            email: 'priya@astreait.com',
            postalCode: '201301',
            phone: '9876543210'
        });
        getStatesByCountry.mockResolvedValue([{ label: 'Uttar Pradesh', value: 'UP' }]);
        getCityByState.mockResolvedValue([{ label: 'Noida', value: 'Noida' }]);
        changeOwnPassword.mockResolvedValue({ success: true });

        const element = createElement('c-profile', { is: Profile });
        document.body.appendChild(element);
        await flushPromises();

        const currPwd = element.shadowRoot.querySelector('[data-pwd-field="currentPassword"]');
        const newPwd = element.shadowRoot.querySelector('[data-pwd-field="newPassword"]');
        const confPwd = element.shadowRoot.querySelector('[data-pwd-field="confirmPassword"]');

        currPwd.value = 'old-password-15plus';
        currPwd.dispatchEvent(new CustomEvent('change'));
        newPwd.value = 'short';
        newPwd.dispatchEvent(new CustomEvent('change'));
        confPwd.value = 'short';
        confPwd.dispatchEvent(new CustomEvent('change'));
        await flushPromises();

        element.shadowRoot.querySelector('[data-action="change-password"]').click();
        await flushPromises();
        expect(element.shadowRoot.textContent).toContain('15 and 128 characters');
        expect(changeOwnPassword).not.toHaveBeenCalled();

        newPwd.value = 'valid-new-passphrase-2026';
        newPwd.dispatchEvent(new CustomEvent('change'));
        confPwd.value = 'valid-new-passphrase-2026';
        confPwd.dispatchEvent(new CustomEvent('change'));
        await flushPromises();

        element.shadowRoot.querySelector('[data-action="change-password"]').click();
        await flushPromises();

        expect(changeOwnPassword).toHaveBeenCalledWith({
            sessionToken: 'sess-prof-2',
            currentPassword: 'old-password-15plus',
            newPassword: 'valid-new-passphrase-2026'
        });
        expect(sessionStorage.getItem('tsSessionToken')).toBeNull();
    });
});
