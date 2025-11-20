"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const cors_1 = __importDefault(require("cors"));
const express_1 = __importDefault(require("express"));
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const app = (0, express_1.default)();
const PORT = Number(process.env.PORT) || 3000;
const USDA_API_KEY = process.env.USDA_API_KEY;
const USDA_BASE_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';
// Enhanced CORS configuration for Safari compatibility
app.use((0, cors_1.default)({
    origin: true, // Allow all origins (or specify your frontend URL)
    credentials: true,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['RateLimit-Reset', 'RateLimit-Remaining', 'RateLimit-Limit']
}));
app.use(express_1.default.json());
// Rate limiting configuration
const limiter = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // Limit each IP to 100 requests per windowMs
    message: {
        error: 'Too many requests from this IP, please try again later.'
    },
    standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders: false, // Disable the `X-RateLimit-*` headers
});
app.use(limiter);
class HttpError extends Error {
    constructor(message, status = 500, details) {
        super(message);
        this.status = status;
        this.details = details;
    }
}
const ensureApiKey = () => {
    if (!USDA_API_KEY) {
        throw new HttpError('USDA_API_KEY is not configured. Please set it before making requests.', 500);
    }
};
const parseLimit = (limitParam) => {
    if (limitParam === undefined) {
        return 5;
    }
    const parsed = Number(limitParam);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new HttpError("Query parameter 'limit' must be a positive number.", 400);
    }
    return Math.min(parsed, 50);
};
const validateFoodInput = (input) => {
    // Trim whitespace
    const trimmed = input.trim();
    // Check if empty after trimming
    if (trimmed.length === 0) {
        throw new HttpError("Invalid food type: Query parameter 'type' cannot be empty or only whitespace. Please provide a valid food name or description.", 400, { providedValue: input, trimmedLength: trimmed.length });
    }
    // Check minimum length (too short might be typos or invalid)
    const MIN_LENGTH = 1;
    if (trimmed.length < MIN_LENGTH) {
        throw new HttpError("Invalid food type: Query parameter 'type' is too short. Please provide a valid food name or description.", 400, { providedValue: input, trimmedLength: trimmed.length, minLength: MIN_LENGTH });
    }
    // Check maximum length (prevent extremely long inputs)
    const MAX_LENGTH = 200;
    if (trimmed.length > MAX_LENGTH) {
        throw new HttpError(`Invalid food type: Query parameter 'type' must be ${MAX_LENGTH} characters or less. Your input was ${trimmed.length} characters. Please shorten your search query.`, 400, { providedValue: trimmed.substring(0, 50) + '...', trimmedLength: trimmed.length, maxLength: MAX_LENGTH });
    }
    // Check for potentially malicious patterns
    // Block SQL injection patterns
    const sqlPatterns = [
        /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|EXECUTE|UNION|SCRIPT)\b)/i,
        /[';*+\-%]/,
        /(--)/,
        /(\/\*)/,
        /(\*\/)/,
    ];
    for (const pattern of sqlPatterns) {
        if (pattern.test(trimmed)) {
            throw new HttpError("Invalid food type: Query parameter 'type' contains potentially malicious characters or SQL injection patterns. Please use only valid food names.", 400, { providedValue: trimmed, reason: 'SQL injection pattern detected' });
        }
    }
    // Block script tags and HTML
    const htmlPatterns = [/<script/i, /<\/script>/i, /<iframe/i, /javascript:/i];
    for (const pattern of htmlPatterns) {
        if (pattern.test(trimmed)) {
            throw new HttpError("Invalid food type: Query parameter 'type' contains potentially malicious HTML or script tags. Please use only valid food names.", 400, { providedValue: trimmed, reason: 'HTML/script injection pattern detected' });
        }
    }
    // Allow only alphanumeric, spaces, hyphens, apostrophes, and common food-related characters
    const allowedPattern = /^[a-zA-Z0-9\s\-'.,&()]+$/;
    if (!allowedPattern.test(trimmed)) {
        const invalidChars = trimmed.split('').filter(char => !allowedPattern.test(char));
        throw new HttpError(`Invalid food type: Query parameter 'type' contains invalid characters: ${[...new Set(invalidChars)].join(', ')}. Only letters, numbers, spaces, hyphens, apostrophes, commas, periods, ampersands, and parentheses are allowed.`, 400, {
            providedValue: trimmed,
            invalidCharacters: [...new Set(invalidChars)],
            allowedPattern: 'letters, numbers, spaces, hyphens, apostrophes, commas, periods, ampersands, parentheses'
        });
    }
    return trimmed;
};
const fetchFromUsda = async (query, limit) => {
    ensureApiKey();
    const searchParams = new URLSearchParams({
        api_key: USDA_API_KEY,
        query,
        pageSize: limit.toString(),
        requireAllWords: 'true'
    });
    const url = `${USDA_BASE_URL}?${searchParams.toString()}`;
    const REQUEST_TIMEOUT = 30000; // 30 seconds
    try {
        // Create an AbortController for timeout handling
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
        let response;
        try {
            response = await fetch(url, {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal
            });
            clearTimeout(timeoutId);
        }
        catch (fetchError) {
            clearTimeout(timeoutId);
            // Handle timeout
            if (fetchError instanceof Error && fetchError.name === 'AbortError') {
                throw new HttpError('Request to USDA API timed out. The service may be experiencing high load. Please try again later.', 504, // Gateway Timeout
                { query, timeout: REQUEST_TIMEOUT });
            }
            // Handle network errors (no internet, DNS failure, etc.)
            if (fetchError instanceof TypeError && fetchError.message.includes('fetch')) {
                throw new HttpError('Network error: Unable to connect to USDA API. Please check your internet connection and try again.', 503, // Service Unavailable
                { query, error: fetchError.message });
            }
            // Handle other fetch errors
            throw new HttpError('Failed to connect to USDA API. Please try again later.', 503, { query, error: fetchError instanceof Error ? fetchError.message : 'Unknown network error' });
        }
        // Handle HTTP error responses
        if (!response.ok) {
            let errorBody;
            try {
                errorBody = await response.text();
            }
            catch {
                errorBody = 'Unable to read error response from USDA API';
            }
            // Map specific HTTP status codes to appropriate error messages
            let errorMessage;
            let statusCode;
            switch (response.status) {
                case 400:
                    errorMessage = 'Invalid request to USDA API. The food search query may be malformed.';
                    statusCode = 400;
                    break;
                case 401:
                    errorMessage = 'USDA API authentication failed. The API key may be invalid or expired.';
                    statusCode = 502; // Bad Gateway - our API key issue
                    break;
                case 403:
                    errorMessage = 'Access forbidden by USDA API. The API key may not have permission for this request.';
                    statusCode = 502;
                    break;
                case 404:
                    errorMessage = 'USDA API endpoint not found.';
                    statusCode = 502;
                    break;
                case 429:
                    errorMessage = 'USDA API rate limit exceeded. Please try again later.';
                    statusCode = 503; // Service Unavailable
                    break;
                case 500:
                case 502:
                case 503:
                    errorMessage = 'USDA API is currently unavailable. Please try again later.';
                    statusCode = 503;
                    break;
                default:
                    errorMessage = `USDA API returned an error (${response.status}). Please try again later.`;
                    statusCode = response.status >= 500 ? 503 : 502;
            }
            throw new HttpError(errorMessage, statusCode, {
                query,
                usdaStatus: response.status,
                usdaError: errorBody
            });
        }
        // Parse JSON response with error handling
        let data;
        try {
            const responseText = await response.text();
            if (!responseText.trim()) {
                throw new HttpError('USDA API returned an empty response. The service may be experiencing issues.', 502, { query });
            }
            try {
                data = JSON.parse(responseText);
            }
            catch (parseError) {
                throw new HttpError('Failed to parse response from USDA API. The service may have returned invalid data.', 502, {
                    query,
                    parseError: parseError instanceof Error ? parseError.message : 'Unknown parsing error',
                    responsePreview: responseText.substring(0, 200)
                });
            }
        }
        catch (error) {
            // Re-throw HttpError instances
            if (error instanceof HttpError) {
                throw error;
            }
            // Handle unexpected errors during parsing
            throw new HttpError('Unexpected error while processing USDA API response.', 502, {
                query,
                error: error instanceof Error ? error.message : 'Unknown error'
            });
        }
        // Validate response structure
        if (!data || typeof data !== 'object') {
            throw new HttpError('USDA API returned an invalid response format.', 502, { query, receivedType: typeof data });
        }
        // Ensure foods is an array
        if (!Array.isArray(data.foods)) {
            throw new HttpError('USDA API returned invalid data structure. Expected foods array.', 502, { query, hasFoods: 'foods' in data, foodsType: typeof data.foods });
        }
        return data;
    }
    catch (error) {
        // Re-throw HttpError instances as-is
        if (error instanceof HttpError) {
            throw error;
        }
        // Handle any other unexpected errors
        throw new HttpError('An unexpected error occurred while fetching data from USDA API.', 500, {
            query,
            error: error instanceof Error ? error.message : 'Unknown error',
            errorType: error instanceof Error ? error.constructor.name : typeof error
        });
    }
};
const NUTRIENT_MATCHERS = {
    calories: { numbers: ['1008'], names: ['energy'] },
    protein: { numbers: ['1003'], names: ['protein'] },
    fat: { numbers: ['1004'], names: ['total lipid (fat)', 'fat'] },
    carbs: { numbers: ['1005'], names: ['carbohydrate, by difference', 'carbohydrate'] }
};
const getNutrientValue = (food, key) => {
    const matchConfig = NUTRIENT_MATCHERS[key];
    const nutrient = food.foodNutrients?.find((entry) => {
        const numberMatch = entry.nutrientNumber && matchConfig.numbers.includes(entry.nutrientNumber);
        const nameMatch = entry.nutrientName &&
            matchConfig.names.includes(entry.nutrientName.toLowerCase());
        return numberMatch || nameMatch;
    }) ?? null;
    return nutrient?.value ?? null;
};
const summarizeFood = (food) => ({
    fdcId: food.fdcId,
    description: food.description,
    brandName: food.brandName ?? null,
    servingSize: food.servingSize ?? null,
    servingSizeUnit: food.servingSizeUnit ?? null,
    calories: getNutrientValue(food, 'calories'),
    macros: {
        proteinGrams: getNutrientValue(food, 'protein'),
        fatGrams: getNutrientValue(food, 'fat'),
        carbsGrams: getNutrientValue(food, 'carbs')
    }
});
// Root endpoint with welcome message, API documentation, and USDA disclaimer
app.get('/', (_req, res) => {
    res.json({
        message: 'Welcome to the USDA Food Data API',
        version: '1.0.0',
        description: 'A RESTful API for searching and retrieving food nutrition data from the USDA Food Data Central database.',
        documentation: {
            baseUrl: process.env.VERCEL_URL
                ? `https://${process.env.VERCEL_URL}`
                : `http://localhost:${PORT}`,
            endpoints: {
                root: {
                    path: '/',
                    method: 'GET',
                    description: 'Returns API documentation and available endpoints',
                    example: '/'
                },
                health: {
                    path: '/health',
                    method: 'GET',
                    description: 'Returns API health status and configuration',
                    example: '/health'
                },
                foods: {
                    path: '/foods',
                    method: 'GET',
                    description: 'Search for foods and retrieve nutrition information',
                    parameters: {
                        type: {
                            required: true,
                            type: 'string',
                            description: 'Food name or description to search for',
                            example: 'apple',
                            validation: {
                                minLength: 1,
                                maxLength: 200,
                                allowedCharacters: 'letters, numbers, spaces, hyphens, apostrophes, commas, periods, ampersands, parentheses'
                            }
                        },
                        limit: {
                            required: false,
                            type: 'number',
                            description: 'Maximum number of results to return',
                            default: 5,
                            min: 1,
                            max: 50,
                            example: 10
                        }
                    },
                    example: '/foods?type=apple&limit=5',
                    response: {
                        query: 'string - The search query used',
                        limit: 'number - The limit applied',
                        totalHits: 'number - Total matching results in USDA database',
                        results: [
                            {
                                fdcId: 'number - Food Data Central ID',
                                description: 'string - Food description',
                                brandName: 'string | null - Brand name if available',
                                servingSize: 'number | null - Serving size',
                                servingSizeUnit: 'string | null - Unit for serving size',
                                calories: 'number | null - Calories per serving',
                                macros: {
                                    proteinGrams: 'number | null - Protein in grams',
                                    fatGrams: 'number | null - Fat in grams',
                                    carbsGrams: 'number | null - Carbohydrates in grams'
                                }
                            }
                        ]
                    }
                }
            }
        },
        features: [
            'Search USDA Food Data Central database',
            'Retrieve detailed nutrition information',
            'Get macronutrients (protein, fat, carbs) and calories',
            'Comprehensive error handling',
            'Rate limiting for API protection',
            'Input validation and sanitization'
        ],
        rateLimiting: {
            window: '15 minutes',
            maxRequests: 100,
            message: 'Rate limit applies per IP address'
        },
        disclaimer: {
            usda: 'This product uses the USDA Food Data Central API but is not endorsed or certified by the USDA. The data provided is sourced from the USDA FoodData Central database (https://fdc.nal.usda.gov/).',
            dataSource: 'USDA FoodData Central',
            dataSourceUrl: 'https://fdc.nal.usda.gov/',
            apiGuide: 'https://fdc.nal.usda.gov/api-guide.html',
            note: 'All nutrition data is provided as-is from the USDA database. This API serves as a wrapper and does not modify or validate the nutritional information provided by the USDA.'
        },
        support: {
            issues: 'For issues or questions, please refer to the project repository or contact the API maintainer.',
            usdaSupport: 'For questions about USDA data, visit: https://fdc.nal.usda.gov/'
        }
    });
});
// Health check endpoint
app.get('/health', (_req, res) => {
    const status = {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        environment: process.env.NODE_ENV || 'development',
        apiKeyConfigured: !!USDA_API_KEY,
    };
    res.json(status);
});
app.get('/foods', async (req, res, next) => {
    try {
        const { type, limit } = req.query;
        // Validate type parameter exists and is a string
        if (type === undefined || type === null) {
            throw new HttpError("Missing required parameter: Query parameter 'type' is required. Please provide a food name or description to search for.", 400, { missingParameter: 'type', example: '?type=apple' });
        }
        if (typeof type !== 'string') {
            throw new HttpError(`Invalid parameter type: Query parameter 'type' must be a string, but received ${typeof type}. Please provide a valid food name or description.`, 400, { providedType: typeof type, providedValue: String(type) });
        }
        // Validate and sanitize input
        const sanitizedType = validateFoodInput(type);
        const parsedLimit = parseLimit(limit);
        // Fetch data from USDA API (with comprehensive error handling)
        const data = await fetchFromUsda(sanitizedType, parsedLimit);
        // Validate response data
        const foods = data.foods || [];
        if (foods.length === 0) {
            return res.status(404).json({
                error: 'No foods found',
                message: `No foods found matching '${sanitizedType}'. Try a different search term or check your spelling.`,
                query: sanitizedType,
                limit: parsedLimit,
                totalHits: data.totalHits || 0,
                results: [],
                suggestions: [
                    'Check your spelling',
                    'Try a more general search term',
                    'Use common food names',
                    'Remove special characters'
                ]
            });
        }
        // Process foods with error handling for individual items
        const processedFoods = [];
        const processingErrors = [];
        for (const food of foods) {
            try {
                // Validate food structure before processing
                if (!food || typeof food !== 'object') {
                    const invalidFdcId = food?.fdcId ?? -1;
                    processingErrors.push({
                        fdcId: invalidFdcId,
                        error: 'Invalid food data structure'
                    });
                    continue;
                }
                // Type guard to ensure food is UsdaFoodItem
                const validFood = food;
                if (typeof validFood.fdcId !== 'number' || !validFood.description) {
                    processingErrors.push({
                        fdcId: validFood.fdcId ?? -1,
                        error: 'Missing required food fields (fdcId or description)'
                    });
                    continue;
                }
                processedFoods.push(summarizeFood(validFood));
            }
            catch (error) {
                const errorFdcId = food?.fdcId ?? -1;
                processingErrors.push({
                    fdcId: errorFdcId,
                    error: error instanceof Error ? error.message : 'Unknown processing error'
                });
            }
        }
        // If all foods failed to process, return an error
        if (processedFoods.length === 0 && processingErrors.length > 0) {
            throw new HttpError('Failed to process food data from USDA API. The response format may be invalid.', 502, {
                query: sanitizedType,
                processingErrors,
                foodsReceived: foods.length
            });
        }
        // Return successful response (with warnings if some items failed)
        const response = {
            query: sanitizedType,
            limit: parsedLimit,
            totalHits: data.totalHits || 0,
            results: processedFoods
        };
        if (processingErrors.length > 0) {
            response.warnings = processingErrors;
        }
        res.json(response);
    }
    catch (error) {
        // All errors are already HttpError instances or will be caught by error handler
        next(error);
    }
});
app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
        // Log error for debugging (but don't expose sensitive details in production)
        const isDevelopment = process.env.NODE_ENV !== 'production';
        console.error(`[${err.status}] ${err.message}`, isDevelopment ? err.details : undefined);
        return res.status(err.status).json({
            error: err.message,
            ...(isDevelopment && err.details ? { details: err.details } : {}),
            timestamp: new Date().toISOString()
        });
    }
    // Handle unexpected errors
    console.error('Unexpected error:', err);
    // Don't expose internal error details in production
    const isDevelopment = process.env.NODE_ENV !== 'production';
    return res.status(500).json({
        error: 'An unexpected internal server error occurred.',
        ...(isDevelopment ? {
            message: err.message,
            stack: err.stack
        } : {}),
        timestamp: new Date().toISOString()
    });
});
// Only start the server if not running as a Vercel serverless function
// Vercel will use the exported app from api/index.ts
if (process.env.VERCEL !== '1' && !process.env.VERCEL_ENV) {
    app.listen(PORT, '0.0.0.0', () => {
        console.log(`Server is running on port ${PORT}`);
        console.log(`Access the API at:`);
        console.log(`  - http://localhost:${PORT}`);
        console.log(`  - http://127.0.0.1:${PORT}`);
        console.log(`  - http://[your-ip]:${PORT}`);
        console.log(`\nTry these endpoints:`);
        console.log(`  - http://localhost:${PORT}/`);
        console.log(`  - http://localhost:${PORT}/health`);
        console.log(`  - http://localhost:${PORT}/foods?type=apple&limit=5`);
    });
}
// Export the app for Vercel serverless functions
exports.default = app;
