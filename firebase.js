
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-database.js";

const firebaseConfig = {
    apiKey: "AIzaSyCOcbrVqySe105Pt5LSXDv93i-aSGEM5iM",
    authDomain: "nova-chat-2edd8.firebaseapp.com",
    databaseURL: "https://nova-chat-2edd8-default-rtdb.firebaseio.com",
    projectId: "nova-chat-2edd8",
    storageBucket: "nova-chat-2edd8.firebasestorage.app",
    messagingSenderId: "642515591",
    appId: "1:642515591:web:4d6e7aea0cc555a9d1ae22"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const database = getDatabase(app);
