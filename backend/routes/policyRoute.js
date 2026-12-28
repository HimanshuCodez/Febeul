import express from 'express';
import { getPolicies, getPolicyByName, createOrUpdatePolicy, deletePolicy, uploadPolicyImage } from '../controllers/policyController.js';
import adminAuth from '../middleware/adminAuth.js';
import { cmsUpload } from '../middleware/multer.js';

const router = express.Router();
router.post('/upload', adminAuth, cmsUpload.single('image'), uploadPolicyImage);

router.route('/')
    .get(getPolicies)
    .post(adminAuth, createOrUpdatePolicy);

router.route('/:policyName')
    .get(getPolicyByName)
    .delete(adminAuth, deletePolicy);

export default router;
