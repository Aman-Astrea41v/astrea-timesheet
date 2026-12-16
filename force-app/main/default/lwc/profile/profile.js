import { LightningElement, track, wire } from 'lwc';
import { MessageContext, publish } from 'lightning/messageService';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';
import getMyProfile from '@salesforce/apex/Users.getMyProfile';
import updateMyProfile from '@salesforce/apex/Users.updateMyProfile';
import changeOwnPassword from '@salesforce/apex/AuthController.changeOwnPassword';
import getCityByState from '@salesforce/apex/ExternalAPICalls.getCityByState';
import getStatesByCountry from '@salesforce/apex/ExternalAPICalls.getStatesByCountry';
import {
    clearSessionState,
    getFormattedNameAndAbbreviation,
    getSessionToken,
    handleSessionExpired,
    isUnauthorizedError,
    showAlert
} from 'c/utils';

export default class Profile extends LightningElement {
    @track user = {};
    @track countries = [{ label: 'India', value: 'IN' }];
    @track states = [];
    @track cities = [];
    @track passwordForm = {
        currentPassword: '',
        newPassword: '',
        confirmPassword: ''
    };

    isLoading = false;
    cannotEdit = true;
    locationLookupFallback = false;
    isChangingPassword = false;
    passwordError = '';

    collegeOptions = [
        { label: 'AIT', value: 'AIT' },
        { label: 'GBU', value: 'GBU' },
        { label: 'GLA', value: 'GLA' }
    ];

    @wire(MessageContext)
    messageContext;

    async connectedCallback() {
        await this.getUserProfile();
    }

    async getUserProfile() {
        const sessionToken = getSessionToken();
        if (!sessionToken) {
            handleSessionExpired(this);
            return;
        }

        try {
            this.isLoading = true;
            const profile = await getMyProfile({ sessionToken });
            const firstName = profile?.firstName || (profile?.fullName || '').split(' ')[0] || '';
            const lastName = profile?.lastName || (profile?.fullName || '').split(' ').slice(1).join(' ') || '';
            const formattedName = getFormattedNameAndAbbreviation(firstName, lastName);

            this.user = {
                Id: profile?.employeeNumber,
                batch: profile?.batch,
                role: profile?.role || 'Employee',
                abbreviation: formattedName?.profileText,
                fullname: formattedName?.fullName,
                fname: firstName || 'N/A',
                lname: lastName || 'N/A',
                email: profile?.email || 'N/A',
                collegeName: profile?.collegeName || 'AIT',
                phone: profile?.phone || '',
                street: profile?.street || '',
                city: profile?.city || '',
                state: profile?.stateCode || 'UP',
                country: profile?.countryCode || 'IN',
                pinCode: profile?.postalCode || ''
            };

            await this.loadLocationDirectories(sessionToken, profile?.stateName || 'Uttar Pradesh');
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                showAlert(this, 'Error', 'Failed to load profile.', 'error');
            }
        } finally {
            this.isLoading = false;
        }
    }

    async loadLocationDirectories(sessionToken, initialStateName) {
        try {
            this.locationLookupFallback = false;
            const fetchedStates = await getStatesByCountry({ sessionToken, countryName: 'India' });
            this.states = Array.isArray(fetchedStates) ? fetchedStates : [];
            const fetchedCities = await getCityByState({
                sessionToken,
                countryName: 'India',
                state: initialStateName || 'Uttar Pradesh'
            });
            this.cities = Array.isArray(fetchedCities) ? fetchedCities : [];
            if (!this.states.length || !this.cities.length) {
                this.locationLookupFallback = true;
            }
        } catch (err) {
            if (isUnauthorizedError(err)) {
                throw err;
            }
            this.states = [];
            this.cities = [];
            this.locationLookupFallback = true;
        }
    }

    get hasStatesList() {
        return !this.locationLookupFallback && this.states && this.states.length > 0;
    }

    get hasCitiesList() {
        return !this.locationLookupFallback && this.cities && this.cities.length > 0;
    }

    get collegeWithSelection() {
        return this.collegeOptions.map((clg) => ({
            ...clg,
            selected: clg.value === this.user.collegeName
        }));
    }

    get statesWithSelection() {
        return (this.states || []).map((st) => ({
            ...st,
            selected: st.value === this.user.state
        }));
    }

    get cityWithSelection() {
        return (this.cities || []).map((ct) => ({
            ...ct,
            selected: ct.value === this.user.city
        }));
    }

    get editButtonText() {
        return !this.cannotEdit ? 'Save Profile' : 'Edit Profile';
    }

    get changePasswordButtonLabel() {
        return this.isChangingPassword ? 'Updating Password...' : 'Update Password';
    }

    async handleStateChange(event) {
        const sessionToken = getSessionToken();
        if (!sessionToken) {
            handleSessionExpired(this);
            return;
        }
        try {
            this.isLoading = true;
            this.user = { ...this.user, state: event.target.value };
            const selectedOpt = event.target.options?.[event.target.selectedIndex];
            const stateLabel = selectedOpt ? selectedOpt.text : event.target.value;
            const fetchedCities = await getCityByState({
                sessionToken,
                countryName: this.countries[0].label,
                state: stateLabel
            });
            this.cities = Array.isArray(fetchedCities) ? fetchedCities : [];
            if (!this.cities.length) {
                this.locationLookupFallback = true;
            }
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                this.cities = [];
                this.locationLookupFallback = true;
            }
        } finally {
            this.isLoading = false;
        }
    }

    handleCityChange(event) {
        this.user = { ...this.user, city: event.target.value };
    }

    updateField(event) {
        const field = event.target?.dataset?.field;
        if (field) {
            this.user = { ...this.user, [field]: event.target.value };
        }
    }

    async cancelEdit() {
        this.cannotEdit = true;
        await this.getUserProfile();
    }

    async updateProfile() {
        if (this.cannotEdit) {
            this.cannotEdit = false;
            return;
        }

        const pinCode = (this.user.pinCode || '').trim();
        const phone = (this.user.phone || '').trim();
        if (!/^[0-9]{6}$/.test(pinCode)) {
            showAlert(
                this,
                'Validation Error',
                'Pin Code must be exact 6 digits and numeric.',
                'error'
            );
            return;
        }
        if (!/^[0-9]{10}$/.test(phone)) {
            showAlert(
                this,
                'Validation Error',
                'Phone must be exact 10 digits and numeric.',
                'error'
            );
            return;
        }

        const sessionToken = getSessionToken();
        if (!sessionToken) {
            handleSessionExpired(this);
            return;
        }

        try {
            this.isLoading = true;
            const response = await updateMyProfile({
                sessionToken,
                address: {
                    street: this.user.street,
                    city: this.user.city,
                    state: this.user.state,
                    postalCode: pinCode
                },
                collegeName: this.user.collegeName,
                phone
            });
            if (response) {
                showAlert(this, 'Success', 'Profile updated successfully.', 'success');
                this.cannotEdit = true;
            } else {
                showAlert(this, 'Error', 'Unable to update profile.', 'error');
            }
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                showAlert(this, 'Error', err?.body?.message || 'Unable to update profile.', 'error');
            }
        } finally {
            this.isLoading = false;
        }
    }

    handlePasswordInput(event) {
        const field = event.target?.dataset?.pwdField;
        if (field) {
            this.passwordForm = { ...this.passwordForm, [field]: event.target.value };
            this.passwordError = '';
        }
    }

    async handleChangePassword() {
        if (this.isChangingPassword) {
            return;
        }
        const { currentPassword, newPassword, confirmPassword } = this.passwordForm;
        if (!currentPassword) {
            this.passwordError = 'Current password is required.';
            return;
        }
        if (!newPassword || newPassword.length < 15 || newPassword.length > 128) {
            this.passwordError = 'New password must be between 15 and 128 characters.';
            return;
        }
        if (newPassword !== confirmPassword) {
            this.passwordError = 'New password and confirmation do not match.';
            return;
        }

        const sessionToken = getSessionToken();
        if (!sessionToken) {
            handleSessionExpired(this);
            return;
        }

        this.isChangingPassword = true;
        this.passwordError = '';
        try {
            const res = await changeOwnPassword({
                sessionToken,
                currentPassword,
                newPassword
            });
            if (res && res.success) {
                this.passwordForm = { currentPassword: '', newPassword: '', confirmPassword: '' };
                clearSessionState();
                showAlert(
                    this,
                    'Password Updated',
                    'Password changed successfully. Please sign in again with your new password.',
                    'success'
                );
                if (this.messageContext) {
                    publish(this.messageContext, MY_CHANNEL, { type: 'SESSION_EXPIRED' });
                }
            } else {
                this.passwordError = res?.message || 'Unable to update password.';
            }
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                this.passwordError = err?.body?.message || 'Unable to update password.';
            }
        } finally {
            this.isChangingPassword = false;
        }
    }
}
