import { LightningElement,wire,api } from 'lwc';
import { showAlert,getCookies } from 'c/utils';
import { MessageContext } from 'lightning/messageService';
// import storeImage from "@salesforce/apex/Reports.storeImage";
import uploadPunchInImage from "@salesforce/apex/DriveIntegration.uploadPunchInImage";
import getUsers from "@salesforce/apex/Users.getUsers";

export default class VideoCapture extends LightningElement {
    cameraStarted = false;
    stream;
    retake = false;
    image = null;
    baseImage = null;
    isLoading = false;
    isCapturing = false;
    isConfirming = false;
    isGoingBack = false;

    @api punchstatus;

    @wire(MessageContext)
    messageContext;

    async renderedCallback(){
        if(!this.retake){
            await this.startCapture();
        }
    }

    async startCapture(){
        if (this.cameraStarted) return;
        this.cameraStarted = true;
        
        const video = this.template.querySelector('.video');
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const hasCamera = devices.some(device => device.kind === 'videoinput');

            if (!hasCamera) {
                await showAlert(
                    this,
                    'Error!',
                    'No camera detected. Please use a device with a working camera.',
                    'error'
                );
                return;
            }

            this.stream = await navigator.mediaDevices.getUserMedia({ video: true });
            video.srcObject = this.stream;

            await new Promise(resolve => {
                video.onloadedmetadata = () => resolve();
            });

            await new Promise(resolve => setTimeout(resolve, 1000));
        } 
        catch (error) {
            console.error('Error accessing camera:', error);
            await showAlert(this,'Error!', 'Error accessing your camera', 'error');
            this.stopCamera(video);
        }
    }

    async confirmImage(){
        this.isLoading = true;
        this.isConfirming = true;
        const video = this.template.querySelector('.video');
        try{

            const email = await getCookies('email'); 
            const user = await getUsers({email:email});
            
            const filename = `${user?.Custom_user?.Name}-${this.punchstatus.toUpperCase()}.png`;
            await uploadPunchInImage({image:this.baseImage,filename:filename});
            
            this.stopCamera(video);
            await showAlert(this,'Success', 'Image Captured Successfully', 'success');
            
            this.dispatchEvent(new CustomEvent('captured', { detail: { success:true,punchstatus:this.punchstatus } }));
        }
        catch(err){
            await showAlert(this,'Error', 'Internal Server Error', 'error');
            console.error(JSON.stringify(err));
        }
        finally{
            this.isLoading = false;
            this.isConfirming = false;
        }
    }

    async retakeImage(){
        this.isGoingBack = true;
        this.isLoading = true;

        this.image = null;
        this.baseImage;
        this.cameraStarted = false;
        this.retake = false;

        this.isLoading = false;
        this.isGoingBack = false;
    }


    async captureImage(){
        this.isLoading = true;
        this.isCapturing = true;
        const video = this.template.querySelector('.video');
        const canvas = document.createElement('canvas');

        try {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            canvas.getContext('2d').drawImage(video, 0, 0);
            this.image = canvas.toDataURL('image/png');
            this.baseImage = this.image.split(",")[1];
            this.stopCamera(video);

            this.retake = true;
        } catch (error) {
            console.error('Error accessing camera:', error);
            await showAlert(this,'Error!', 'Error accessing your camera', 'error');
            this.stopCamera(video);
        }
        finally{
            this.isLoading = false;
            this.isCapturing = false;
        }
    }

    disconnectedCallback(){
        this.stopCamera(this.template.querySelector('.video'));
    }

    stopCamera(video) {
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
        }
        if (video) {
            video.srcObject = null;
        }
    }

}