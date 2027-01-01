// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyATLKou1QR2K4rCd9rGo33_EvHYljC5jQA",
  authDomain: "chess-2dd65.firebaseapp.com",
  projectId: "chess-2dd65",
  storageBucket: "chess-2dd65.firebasestorage.app",
  messagingSenderId: "687265716563",
  appId: "1:687265716563:web:ed559d4d61278a45aaa9a6",
  measurementId: "G-HX31EMVKF2"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
