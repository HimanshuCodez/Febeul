import cmsModel from '../models/cmsModel.js';
import policyModel from '../models/policyModel.js';
import { publicDiscovery } from '../../shared/storefrontDiscovery.js';
import { isEmailTemplateCmsName } from '../utils/emailTemplates.js';
import { mediaStorage, mediaStorageError, sendMediaError } from '../services/mediaStorage.js';
import { invalidateReturnSettingsCache } from '../utils/returnStatus.js';
import { DEFAULT_SOCIAL_SETTINGS, validateSocialSettings } from '../utils/socialSettings.js';
import { DEFAULT_LUXE_PAGE_CONTENT, validateLuxePageContent } from '../utils/luxePageContent.js';
import { getPublicGiftOffer, validateGiftOfferForSave } from '../utils/homeGiftOffer.js';
import { DEFAULT_LUXE_POPUP, resolveLuxePopup, validateLuxePopup } from '../../shared/luxePopup.js';
import { resolveStorefrontTheme, validateStorefrontTheme } from '../../shared/storefrontTheme.js';
import { STOREFRONT_BOOTSTRAP_NAMES, publicStorefrontBootstrap } from '../../shared/storefrontBootstrap.js';

// @desc    Get CMS content by name
// @route   GET /api/cms/:name
// @access  Public
const getCmsContent = async (req, res) => {
    try {
        if (isEmailTemplateCmsName(req.params.name)) return res.status(404).json({ success: false, message: 'Content not found' });
        if (req.params.name === 'storefront_discovery') {
            const [social, policies] = await Promise.all([cmsModel.findOne({ name: 'socialSettings' }).select('content').lean(), policyModel.find({}).select('policyName pageTitle content updatedAt').lean()]);
            res.set('Cache-Control', 'public, max-age=0, s-maxage=60');
            return res.json({ success: true, content: publicDiscovery({ socialSettings: social?.content || DEFAULT_SOCIAL_SETTINGS, policies }) });
        }
        if (req.params.name === 'storefront_bootstrap') {
            const entries = await cmsModel.find({ name: { $in: STOREFRONT_BOOTSTRAP_NAMES } }, 'name content').lean();
            res.set('Cache-Control', 'public, max-age=0, s-maxage=60');
            return res.json({ success: true, content: publicStorefrontBootstrap(Object.fromEntries(entries.map(entry => [entry.name, entry.content]))) });
        }
        const content = await cmsModel.findOne({ name: req.params.name });
        if (req.params.name === 'themeSettings') {
            res.set('Cache-Control', 'no-store');
            return res.json({ success: true, content: resolveStorefrontTheme(content?.content) });
        }
        if (req.params.name === 'homeGiftOffer') {
            res.set('Cache-Control', 'no-store');
            return res.json({ success: true, content: await getPublicGiftOffer(content?.content) });
        }
        if (req.params.name === 'luxePopup') {
            res.set('Cache-Control', 'no-store');
            return res.json({ success: true, content: content ? resolveLuxePopup(content.content) : DEFAULT_LUXE_POPUP });
        }
        if (content) {
            res.json({ success: true, content: content.content });
        } else if (req.params.name === 'socialSettings') {
            res.json({ success: true, content: DEFAULT_SOCIAL_SETTINGS });
        } else if (req.params.name === 'luxePage') {
            res.json({ success: true, content: DEFAULT_LUXE_PAGE_CONTENT });
        } else {
            res.json({ success: false, message: 'Content not found' });
        }
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error' });
    }
};

// @desc    Update CMS content
// @route   POST /api/cms
// @access  Private/Admin
const updateCmsContent = async (req, res) => {
    try {
        const { name, content } = req.body;
        if (typeof name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(name)) return res.status(400).json({ success: false, message: 'Invalid content name.' });
        if (isEmailTemplateCmsName(name)) return res.status(403).json({ success: false, message: 'Use the email template endpoint.' });
        let savedContent = content;
        if (name === 'themeSettings') {
            try { savedContent = validateStorefrontTheme(content); }
            catch (error) { return res.status(400).json({ success: false, message: error.message }); }
        }
        if (name === 'luxePopup') {
            try { savedContent = validateLuxePopup(content); }
            catch (error) { return res.status(400).json({ success: false, message: error.message }); }
        }
        if (name === 'homeGiftOffer') {
            try {
                savedContent = await validateGiftOfferForSave(content);
            } catch (error) {
                return res.status(400).json({ success: false, message: "Unable to complete request." });
            }
        }
        if (name === 'socialSettings') {
            try {
                savedContent = validateSocialSettings(content);
            } catch (error) {
                return res.status(400).json({ success: false, message: "Unable to complete request." });
            }
        }
        if (name === 'luxePage') {
            try {
                savedContent = validateLuxePageContent(content);
            } catch (error) {
                return res.status(400).json({ success: false, message: "Unable to complete request." });
            }
        }

        const updatedContent = await cmsModel.findOneAndUpdate(
            { name },
            { 
                content: savedContent,
                creator: {
                    name: req.userName || 'Admin',
                    email: req.userEmail || '',
                    role: req.role || 'admin'
                }
            },
            { new: true, upsert: true, runValidators: true }
        );

        // The return thresholds are read from siteSettings behind a short cache;
        // drop it so a changed threshold re-classifies every return on the very
        // next request rather than up to 30s later.
        if (name === 'siteSettings') invalidateReturnSettingsCache();

        res.status(201).json({ success: true, content: updatedContent.content });
    } catch (error) {
        res.status(400).json({ success: false, message: 'Error updating CMS content' });
    }
};

// @desc    Upload image for CMS
// @route   POST /api/cms/upload
// @access  Private/Admin
const uploadCmsImage = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'No file uploaded' });
        }

        // Keep the original GIF and all frames; do not flatten it into a still image.
        const result = await mediaStorage.upload(req.file.path, { folder: 'cms', timeout: 120000 });
        res.json({ success: true, imageUrl: result.url });
    } catch (error) {
        sendMediaError(res, mediaStorageError(error));
    }
};

export { getCmsContent, updateCmsContent, uploadCmsImage };
