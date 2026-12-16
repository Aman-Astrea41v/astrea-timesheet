import { createElement } from '@lwc/engine-dom';
import Toast from 'c/toast';
import { subscribe, unsubscribe } from 'lightning/messageService';

const flushPromises = async () => {
    for (let i = 0; i < 4; i++) {
        await Promise.resolve();
    }
};

describe('c-toast', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.clearAllTimers();
        jest.useRealTimers();
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        jest.clearAllMocks();
    });

    it('subscribes to ToastMessage channel, displays toast, and unsubscribes on disconnect', async () => {
        let messageHandler;
        subscribe.mockImplementation((ctx, channel, cb) => {
            messageHandler = cb;
            return { id: 'sub-1' };
        });

        const element = createElement('c-toast', { is: Toast });
        document.body.appendChild(element);
        await flushPromises();

        expect(subscribe).toHaveBeenCalledTimes(1);
        messageHandler({ title: 'Saved', message: 'Record updated', variant: 'success' });
        await flushPromises();

        expect(element.shadowRoot.querySelector('.toast-title').textContent).toBe('Saved');
        expect(element.shadowRoot.querySelector('.toast-message').textContent).toBe('Record updated');

        document.body.removeChild(element);
        expect(unsubscribe).toHaveBeenCalledWith({ id: 'sub-1' });
    });
});
