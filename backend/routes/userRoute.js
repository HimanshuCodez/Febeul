import { authInput, authRateLimit } from '../middleware/security.js';
import { getAuthConfig, requireTurnstile } from '../middleware/turnstile.js';
import express from 'express';
import { loginUser, registerUser, adminLogin, getProfile, forgotPassword, verifyPasswordOtp, resetPassword, addAddress, updateAddress, addBankAccount, removeBankAccount, pincodeProxy, getAllUsers, getWishlist, addToWishlist, removeFromWishlist, googleLogin, decrementGiftWraps, sendAdminOTP, adminOtpLogin } from '../controllers/userController.js';
import authUser from '../middleware/auth.js';
import adminAuth from '../middleware/adminAuth.js';
import { savePayoutDetails, removePayoutDetails } from '../controllers/payoutDetailsController.js';

const userRouter = express.Router();

// Pincode Proxy Route (Must be public)
userRouter.get('/pincode-check/:zip', pincodeProxy)

// Auth Routes
userRouter.get('/auth-config', getAuthConfig)
// Registration requires the single-use proof issued by the protected email verification route.
userRouter.post('/register', authInput, authRateLimit, registerUser)
userRouter.post('/login', authInput, requireTurnstile, authRateLimit, loginUser)
userRouter.post('/google-login', authInput, requireTurnstile, authRateLimit, googleLogin)
userRouter.post('/admin', authInput, authRateLimit, adminLogin)
userRouter.post('/admin-send-otp', authInput, authRateLimit, sendAdminOTP)
userRouter.post('/admin-otp-login', authInput, authRateLimit, adminOtpLogin)

// Protected Routes
userRouter.get('/profile', authUser, getProfile)
userRouter.post('/add-address', authUser, addAddress)
userRouter.post('/update-address', authUser, updateAddress)
userRouter.post('/bank-account/add', authUser, addBankAccount)
userRouter.post('/bank-account/remove', authUser, removeBankAccount)
userRouter.post('/payout-details/save', authUser, savePayoutDetails)
userRouter.post('/payout-details/remove', authUser, removePayoutDetails)
userRouter.get('/allusers', adminAuth, getAllUsers)

// Password Reset Routes
userRouter.post('/forgot-password', authInput, authRateLimit, forgotPassword);
userRouter.post('/verify-password-otp', authInput, authRateLimit, verifyPasswordOtp);
userRouter.post('/reset-password', authInput, authRateLimit, resetPassword);

// Wishlist Routes
userRouter.get('/wishlist', authUser, getWishlist);
userRouter.post('/wishlist/add', authUser, addToWishlist);
userRouter.post('/wishlist/remove', authUser, removeFromWishlist);

// Gift Wrap Routes
userRouter.post('/giftwrap/decrement', authUser, decrementGiftWraps);

export default userRouter;
