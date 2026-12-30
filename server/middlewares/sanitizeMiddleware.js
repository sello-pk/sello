/**
 * Input Sanitization Middleware
 * Prevents XSS attacks and sanitizes user input
 */

import Logger from '../utils/logger.js';

// Earlier versions saved these codes instead of the real characters. Text that comes back is put right.
const SAVED_CODES = { '&amp;': '&', '&quot;': '"', '&#x27;': "'", '&#x2F;': '/', '&lt;': '<', '&gt;': '>' };

/**
 * Sanitize string input - remove HTML tags, keep every other character as typed.
 * Pages and emails escape text when they show it, so it must not be escaped here too.
 * @param {String} str - Input string
 * @returns {String} Sanitized string
 */
const sanitizeString = (str) => {
    if (typeof str !== 'string') return str;
    let sanitized = str.replace(/&(?:amp|quot|lt|gt|#x27|#x2F);/g, (code) => SAVED_CODES[code]);
    // Repeat until nothing changes, so a tag cannot be hidden inside another tag.
    for (let previous; previous !== sanitized;) {
        previous = sanitized;
        sanitized = sanitized
            .replace(/<[a-z!/?][^>]*>/gi, '')
            .replace(/on\w+\s*=\s*["'][^"']*["']/gi, '')
            .replace(/<(?=[a-z!/?])/gi, '');
    }
    return sanitized.trim();
};

/** Removes every key that starts with "$", so a request can never put a database operator such as {"$gt": ""} into a query. */
export const dropOperators = (value) => {
    if (!value || typeof value !== 'object') return value;
    for (const key of Object.keys(value)) {
        if (key.startsWith('$')) delete value[key];
        else dropOperators(value[key]);
    }
    return value;
};

/** For every request. cookie-parser turns a cookie such as j:{"$gt":""} into an object, but SELLO's own cookies are always text. */
export const plainInput = (req, _res, next) => {
    for (const cookies of [req.cookies, req.signedCookies]) {
        for (const key of Object.keys(cookies || {})) if (typeof cookies[key] !== 'string') delete cookies[key];
    }
    dropOperators(req.body);
    dropOperators(req.query);
    next();
};

/**
 * Sanitize object recursively
 * @param {Object} obj - Object to sanitize
 * @param {Array} excludeFields - Fields to exclude from sanitization
 * @returns {Object} Sanitized object
 */
const sanitizeObject = (obj, excludeFields = []) => {
    if (!obj || typeof obj !== 'object') return obj;
    
    if (Array.isArray(obj)) {
        return obj.map(item => sanitizeObject(item, excludeFields));
    }
    
    const sanitized = {};
    for (const [key, value] of Object.entries(obj)) {
        // Skip excluded fields (like passwords, tokens, HTML content from editors)
        if (excludeFields.includes(key)) {
            sanitized[key] = value;
            continue;
        }
        
        if (typeof value === 'string') {
            // Don't sanitize URLs, emails, or JSON strings
            if (
                key.toLowerCase().includes('url') ||
                key.toLowerCase().includes('email') ||
                key.toLowerCase().includes('link') ||
                key.toLowerCase().includes('image') ||
                key.toLowerCase().includes('avatar') ||
                key === 'geoLocation' ||
                key === 'content' || // Blog content from editor
                key === 'description' || // Rich text descriptions
                key === 'contactNumber' ||
                key === 'whatsappNumber'
            ) {
                sanitized[key] = value;
            } else {
                sanitized[key] = sanitizeString(value);
            }
        } else if (typeof value === 'object' && value !== null) {
            sanitized[key] = sanitizeObject(value, excludeFields);
        } else {
            sanitized[key] = value;
        }
    }
    
    return sanitized;
};

/**
 * Middleware to sanitize request body, query, and params
 * @param {Array} excludeFields - Fields to exclude from sanitization
 */
export const sanitizeInput = (excludeFields = []) => {
    return (req, res, next) => {
        try {
            // Sanitize request body
            if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
                req.body = sanitizeObject(req.body, excludeFields);
            }
            
            // Sanitize query parameters - handle read-only properties safely
            if (req.query && typeof req.query === 'object') {
                try {
                    const queryKeys = Object.keys(req.query);
                    queryKeys.forEach(key => {
                        // Skip excluded fields
                        if (excludeFields.includes(key)) {
                            return;
                        }
                        
                        const value = req.query[key];
                        if (typeof value === 'string') {
                            // Don't sanitize URLs, emails, or JSON strings
                            if (
                                !key.toLowerCase().includes('url') &&
                                !key.toLowerCase().includes('email') &&
                                !key.toLowerCase().includes('link') &&
                                !key.toLowerCase().includes('image') &&
                                !key.toLowerCase().includes('avatar') &&
                                key !== 'geoLocation' &&
                                key !== 'content' &&
                                key !== 'description' &&
                                key !== 'contactNumber' &&
                                key !== 'whatsappNumber'
                            ) {
                                req.query[key] = sanitizeString(value);
                            }
                        } else if (typeof value === 'object' && value !== null) {
                            req.query[key] = sanitizeObject(value, excludeFields);
                        }
                    });
                } catch (queryError) {
                    // req.query might be read-only, skip sanitization
                    console.warn("Could not sanitize query parameters:", queryError.message);
                }
            }
            
            // Sanitize URL parameters - handle read-only properties safely
            if (req.params && typeof req.params === 'object') {
                try {
                    const paramKeys = Object.keys(req.params);
                    paramKeys.forEach(key => {
                        // Skip excluded fields
                        if (excludeFields.includes(key)) {
                            return;
                        }
                        
                        const value = req.params[key];
                        if (typeof value === 'string') {
                            req.params[key] = sanitizeString(value);
                        } else if (typeof value === 'object' && value !== null) {
                            req.params[key] = sanitizeObject(value, excludeFields);
                        }
                    });
                } catch (paramsError) {
                    // req.params might be read-only, skip sanitization
                    console.warn("Could not sanitize URL parameters:", paramsError.message);
                }
            }
        } catch (error) {
            Logger.error("Sanitization error:", error);
            // Continue even if sanitization fails to prevent breaking the request
        }
        
        next();
    };
};

/**
 * Sanitize specific field
 * @param {String} field - Field name to sanitize
 */
export const sanitizeField = (field) => {
    return (req, res, next) => {
        if (req.body && req.body[field] && typeof req.body[field] === 'string') {
            req.body[field] = sanitizeString(req.body[field]);
        }
        next();
    };
};

/**
 * Validate and sanitize MongoDB ObjectId
 * @param {String} id - ID to validate
 * @returns {Boolean} True if valid
 */
export const isValidObjectId = (id) => {
    if (!id || typeof id !== 'string') return false;
    return /^[0-9a-fA-F]{24}$/.test(id);
};

/**
 * Middleware to validate ObjectId parameters
 */
export const validateObjectId = (paramName = 'id') => {
    return (req, res, next) => {
        const id = req.params[paramName] || req.body[paramName] || req.query[paramName];
        
        if (id && !isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: `Invalid ${paramName}. Must be a valid MongoDB ObjectId.`
            });
        }
        
        next();
    };
};

