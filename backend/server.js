const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const path = require('path');
const fs = require('fs');

// NEW IMPORTS
const http = require('http');
const mongoSanitize = require('express-mongo-sanitize');
const xss = require('xss-clean');
const hpp = require('hpp');

// Load environment variables
dotenv.config();

// Import routes
const authRoutes = require('./routes/authRoutes');
const eventHostRoutes = require('./routes/eventHostRoutes');
const eventAttendeeRoutes = require('./routes/eventAttendeeRoutes');
const eventStaffRoutes = require('./routes/eventStaffRoutes');
const demoPaymentRoutes = require('./routes/paymentRoutes');
const onboardingRoutes = require('./routes/onBoardingRoutes');
const eventsRoutes = require('./routes/eventsRoutes');

// NEW ROUTE IMPORTS FOR ENHANCED FUNCTIONALITY
let userRoutes = null;
try {
  userRoutes = require('./routes/userRoutes');
  console.log('✅ User routes loaded');
} catch (error) {
  console.warn('⚠️ User routes not found, staff assignment may be limited');
}

// AI SERVICE IMPORTS (with error handling)
let realtimeService = null;
let aiRoutes = null;
let enhancedStaffRoutes = null;

try {
  realtimeService = require('./services/realtimeService');
  console.log('✅ Real-time service loaded');
} catch (error) {
  console.warn('⚠️ Real-time service not found:', error.message);
}

try {
  aiRoutes = require('./routes/aiRoutes');
  console.log('✅ AI routes loaded');
} catch (error) {
  console.warn('⚠️ AI routes not found:', error.message);
}

try {
  enhancedStaffRoutes = require('./routes/enhancedStaffRoutes');
  console.log('✅ Enhanced staff routes loaded');
} catch (error) {
  console.warn('⚠️ Enhanced staff routes not found, using standard staff routes');
}

const app = express();
const PORT = process.env.PORT || 5000;

// CREATE HTTP SERVER
const server = http.createServer(app);

// Trust proxy for rate limiting and real IP
app.set('trust proxy', 1);

// ENSURE UPLOADS DIRECTORIES EXIST
const uploadsDir = path.join(__dirname, 'uploads');
const eventsUploadsDir = path.join(uploadsDir, 'events');
const profileUploadsDir = path.join(uploadsDir, 'profiles');

[uploadsDir, eventsUploadsDir, profileUploadsDir].forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    console.log(`📁 Created directory: ${dir}`);
  }
});

// ENHANCED SECURITY MIDDLEWARE
app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
            fontSrc: ["'self'", "https://fonts.gstatic.com"],
            imgSrc: [
                "'self'", 
                "data:", 
                "https://res.cloudinary.com", 
                "https://images.unsplash.com", 
                "https://placehold.co",
                "https://via.placeholder.com",
                `http://localhost:${PORT}` // Allow local uploaded images
            ],
            scriptSrc: ["'self'"],
            connectSrc: ["'self'", process.env.FRONTEND_URL || "http://localhost:5173"],
        },
    },
}));

app.use(mongoSanitize()); // Prevent NoSQL injection
app.use(xss()); // Clean user input from malicious HTML
app.use(hpp()); // Prevent HTTP Parameter Pollution

// CORS configuration
app.use(cors({
  origin: process.env.FRONTEND_URL || "http://localhost:5173",
  credentials: true,
  allowedHeaders: ["Authorization", "Content-Type"],
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"]
}));

// DEVELOPMENT-FRIENDLY RATE LIMITING
const isProduction = process.env.NODE_ENV === 'production';

if (isProduction) {
    // PRODUCTION: Apply strict rate limiting
    const limiter = rateLimit({
        windowMs: 15 * 60 * 1000, // 15 minutes
        max: 100, // limit each IP to 100 requests per windowMs
        message: {
            success: false,
            message: 'Too many requests from this IP, please try again later.'
        },
        standardHeaders: true,
        legacyHeaders: false
    });

    const authLimiter = rateLimit({
        windowMs: 15 * 60 * 1000, // 15 minutes
        max: 10, // limit each IP to 10 auth requests per windowMs
        message: {
            success: false,
            message: 'Too many authentication attempts, please try again later.'
        }
    });

    const uploadLimiter = rateLimit({
        windowMs: 15 * 60 * 1000, // 15 minutes
        max: 50, // limit file uploads
        message: {
            success: false,
            message: 'Too many file uploads, please try again later.'
        }
    });

    app.use('/api/', limiter);
    app.use('/api/auth/', authLimiter);
    app.use('/api/host/events', uploadLimiter); // Rate limit file uploads
    
    console.log('✅ Rate limiting enabled (Production mode)');
} else {
    // DEVELOPMENT: Disable rate limiting
    console.log('⚠️ Rate limiting disabled (Development mode)');
}

// Body parsing middleware with increased limits for file uploads
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// STATIC FILE SERVING FOR UPLOADS
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
    maxAge: '1d', // Cache uploaded files for 1 day
    etag: true,
    lastModified: true,
    setHeaders: (res, path) => {
        if (path.includes('events')) {
            res.setHeader('Cache-Control', 'public, max-age=86400'); // Cache event images for 1 day
        }
    }
}));

console.log('📁 Static file serving enabled for uploads at /uploads');

// Database connection
const connectDB = async () => {
    try {
        const conn = await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/Tickmate', {
            useNewUrlParser: true,
            useUnifiedTopology: true
        });
        console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
        console.log(`📊 Database: ${conn.connection.name}`);
    } catch (error) {
        console.error(`❌ MongoDB Connection Error: ${error.message}`);
        process.exit(1);
    }
};

// Connect to database
connectDB();

// INITIALIZE REAL-TIME SERVICE (if available)
if (realtimeService) {
    try {
        realtimeService.initialize(server);
        console.log('✅ Real-time service initialized');
    } catch (error) {
        console.error('❌ Error initializing real-time service:', error.message);
    }
}

// API Routes - Core Routes
app.use('/api/auth', authRoutes);
app.use('/api/host', eventHostRoutes); // Includes staff assignment functionality
app.use('/api/attendee', eventAttendeeRoutes);
app.use('/api/staff', eventStaffRoutes); // Staff dashboard and operations
app.use('/api/payments', demoPaymentRoutes);
app.use('/api/onboarding', onboardingRoutes);
app.use('/api/events', eventsRoutes);

console.log('✅ Core API routes mounted:');
console.log('   - /api/auth (Authentication & User Management)');
console.log('   - /api/host (Event Management + Staff Assignment)');
console.log('   - /api/attendee (Ticket Booking & Management)');
console.log('   - /api/staff (Staff Dashboard & Operations)');
console.log('   - /api/payments (Payment Processing)');
console.log('   - /api/onboarding (User Onboarding)');
console.log('   - /api/events (Public Events & Discovery)');

// USER ROUTES (if available) - For staff user management
if (userRoutes) {
    app.use('/api/users', userRoutes);
    console.log('✅ User management routes mounted at /api/users');
} else {
    // Fallback user routes for basic functionality
    app.get('/api/users', (req, res) => {
        res.status(501).json({
            success: false,
            message: 'User management routes not implemented. Please create /routes/userRoutes.js'
        });
    });
    console.log('⚠️ Fallback user routes created (limited functionality)');
}

// ENHANCED STAFF ROUTES (if available)
if (enhancedStaffRoutes) {
    app.use('/api/staff-enhanced', enhancedStaffRoutes);
    console.log('✅ Enhanced staff routes mounted at /api/staff-enhanced');
}

// AI ROUTES (if available)
if (aiRoutes) {
    app.use('/api/ai', aiRoutes);
    console.log('✅ AI routes mounted at /api/ai');
}

// Health check endpoint with enhanced information
app.get('/api/health', (req, res) => {
    const uptime = process.uptime();
    const memory = process.memoryUsage();
    
    res.status(200).json({
        success: true,
        message: 'TapIn Event Platform API is running!',
        timestamp: new Date().toISOString(),
        uptime: `${Math.floor(uptime / 60)}m ${Math.floor(uptime % 60)}s`,
        environment: process.env.NODE_ENV || 'development',
        version: '2.1.0',
        memory: {
            rss: `${Math.round(memory.rss / 1024 / 1024)}MB`,
            heapUsed: `${Math.round(memory.heapUsed / 1024 / 1024)}MB`,
            heapTotal: `${Math.round(memory.heapTotal / 1024 / 1024)}MB`
        },
        features: {
            realTimeEnabled: !!realtimeService,
            aiEnabled: !!aiRoutes,
            enhancedStaffEnabled: !!enhancedStaffRoutes,
            standardStaffEnabled: true,
            userManagementEnabled: !!userRoutes,
            fileUploadsEnabled: true,
            rateLimitingEnabled: isProduction,
            staffManagementEnabled: true,
            staticFileServing: true
        },
        routes: {
            auth: '/api/auth',
            host: '/api/host',
            attendee: '/api/attendee',
            staff: '/api/staff',
            users: '/api/users',
            payments: '/api/payments',
            onboarding: '/api/onboarding',
            events: '/api/events',
            uploads: '/uploads',
            ...(aiRoutes && { ai: '/api/ai' }),
            ...(enhancedStaffRoutes && { staffEnhanced: '/api/staff-enhanced' })
        }
    });
});

// System status endpoint
app.get('/api/status', (req, res) => {
    res.status(200).json({
        success: true,
        status: 'operational',
        services: {
            database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
            realtime: !!realtimeService ? 'enabled' : 'disabled',
            ai: !!aiRoutes ? 'enabled' : 'disabled',
            fileUploads: fs.existsSync(uploadsDir) ? 'ready' : 'error'
        },
        timestamp: new Date().toISOString()
    });
});

// Root endpoint
app.get('/', (req, res) => {
    res.status(200).json({
        success: true,
        message: '🎪 Welcome to TapIn Event Platform API',
        version: '2.1.0',
        description: 'Complete event management platform with staff assignment, real-time notifications, and AI-powered features',
        documentation: '/api/health',
        quickStart: {
            health: '/api/health',
            status: '/api/status',
            authentication: '/api/auth',
            events: '/api/events',
            uploads: '/uploads'
        },
        endpoints: {
            auth: '/api/auth',
            host: '/api/host',
            attendee: '/api/attendee',
            staff: '/api/staff',
            users: '/api/users',
            payments: '/api/payments',
            onboarding: '/api/onboarding',
            events: '/api/events',
            uploads: '/uploads',
            ...(aiRoutes && { ai: '/api/ai' }),
            ...(enhancedStaffRoutes && { staffEnhanced: '/api/staff-enhanced' })
        },
        features: {
            eventManagement: true,
            staffAssignment: true,
            ticketBooking: true,
            fileUploads: true,
            realTime: !!realtimeService,
            ai: !!aiRoutes,
            enhancedSecurity: true,
            enhancedStaff: !!enhancedStaffRoutes,
            rateLimiting: isProduction,
            userManagement: !!userRoutes
        }
    });
});

// Debug routes (remove in production)
if (!isProduction) {
    // Route debugging
    app.get('/debug/routes', (req, res) => {
        const routes = [];
        
        function extractRoutes(stack, basePath = '') {
            stack.forEach((layer) => {
                if (layer.route) {
                    // Regular route
                    const methods = Object.keys(layer.route.methods);
                    routes.push({
                        path: basePath + layer.route.path,
                        methods: methods.map(m => m.toUpperCase())
                    });
                } else if (layer.name === 'router' && layer.regexp) {
                    // Router middleware
                    const match = layer.regexp && layer.regexp.source
                        .replace('\\/?', '') // Remove optional trailing slash
                        .replace('(?=\\/|$)', '') // Remove Express-specific lookahead
                        .match(/^\\\/(.+)$/);

                    if (match) {
                        const routerPath = '/' + match[1].replace(/\\\//g, '/');
                        if (layer.handle && layer.handle.stack) {
                            extractRoutes(layer.handle.stack, basePath + routerPath);
                        }
                    }
                }
            });
        }

        extractRoutes(app._router.stack);
        
        res.json({
            success: true,
            routes: routes.sort((a, b) => a.path.localeCompare(b.path)),
            totalRoutes: routes.length,
            uploadDirectories: {
                uploads: fs.existsSync(uploadsDir),
                events: fs.existsSync(eventsUploadsDir),
                profiles: fs.existsSync(profileUploadsDir)
            }
        });
    });

    // File system debug
    app.get('/debug/uploads', (req, res) => {
        const getDirectoryInfo = (dirPath) => {
            if (!fs.existsSync(dirPath)) return null;
            
            const files = fs.readdirSync(dirPath);
            return {
                path: dirPath,
                exists: true,
                fileCount: files.length,
                files: files.slice(0, 10), // Show first 10 files
                totalSize: files.reduce((size, file) => {
                    try {
                        const stat = fs.statSync(path.join(dirPath, file));
                        return size + stat.size;
                    } catch (e) {
                        return size;
                    }
                }, 0)
            };
        };

        res.json({
            success: true,
            directories: {
                uploads: getDirectoryInfo(uploadsDir),
                events: getDirectoryInfo(eventsUploadsDir),
                profiles: getDirectoryInfo(profileUploadsDir)
            }
        });
    });

    // Request debugging middleware
    app.use((req, res, next) => {
        if (req.url.includes('/api/staff/') || req.url.includes('/api/host/') || req.url.includes('/api/auth/')) {
            console.log(`🔍 ${req.method} ${req.url} from ${req.ip}`);
        }
        next();
    });
    
    console.log('🔧 Debug routes enabled:');
    console.log('   - GET /debug/routes (Route listing)');
    console.log('   - GET /debug/uploads (File system info)');
}

// Global error handling middleware
app.use((err, req, res, next) => {
    console.error('Global Error Handler:', {
        message: err.message,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined,
        url: req.url,
        method: req.method,
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        timestamp: new Date().toISOString()
    });

    // Mongoose validation error
    if (err.name === 'ValidationError') {
        const errors = Object.values(err.errors).map(e => e.message);
        return res.status(400).json({
            success: false,
            message: 'Validation Error',
            errors
        });
    }

    // Mongoose duplicate key error
    if (err.code === 11000) {
        const field = Object.keys(err.keyValue)[0];
        return res.status(400).json({
            success: false,
            message: `${field} already exists`
        });
    }

    // JWT errors
    if (err.name === 'JsonWebTokenError') {
        return res.status(401).json({
            success: false,
            message: 'Invalid token'
        });
    }

    if (err.name === 'TokenExpiredError') {
        return res.status(401).json({
            success: false,
            message: 'Token expired'
        });
    }

    // Multer errors (file upload)
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
            success: false,
            message: 'File too large (max 50MB allowed)'
        });
    }

    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({
            success: false,
            message: 'Unexpected file field'
        });
    }

    // Default error response
    res.status(err.statusCode || 500).json({
        success: false,
        message: err.message || 'Internal Server Error',
        ...(process.env.NODE_ENV === 'development' && { 
            stack: err.stack,
            details: err
        })
    });
});

// Handle 404 routes
app.use('*', (req, res) => {
    res.status(404).json({
        success: false,
        message: `Route ${req.originalUrl} not found`,
        availableEndpoints: [
            '/api/auth',
            '/api/host',
            '/api/attendee',
            '/api/staff',
            '/api/users',
            '/api/payments',
            '/api/onboarding',
            '/api/events',
            '/api/health',
            '/api/status',
            '/uploads'
        ]
    });
});

// Graceful shutdown
const gracefulShutdown = (signal) => {
    console.log(`${signal} received, shutting down gracefully...`);
    
    server.close(() => {
        console.log('HTTP server closed');
        
        mongoose.connection.close(() => {
            console.log('MongoDB connection closed');
            process.exit(0);
        });
    });

    // Force close after 30 seconds
    setTimeout(() => {
        console.error('Could not close connections in time, forcefully shutting down');
        process.exit(1);
    }, 30000);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err);
    gracefulShutdown('UNCAUGHT_EXCEPTION');
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
    gracefulShutdown('UNHANDLED_REJECTION');
});

// START SERVER WITH SOCKET.IO SUPPORT
server.listen(PORT, () => {
    console.log('\n' + '='.repeat(80));
    console.log('🚀 TapIn Event Platform Server Started Successfully!');
    console.log('='.repeat(80));
    console.log(`📍 Server URL: http://localhost:${PORT}`);
    console.log(`📊 Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`📚 Database: ${process.env.MONGO_URI?.includes('localhost') ? 'Local MongoDB' : 'Remote MongoDB'}`);
    console.log(`🌐 CORS Origin: ${process.env.FRONTEND_URL || 'http://localhost:5173'}`);
    console.log(`🛡️  Rate Limiting: ${isProduction ? 'ENABLED' : 'DISABLED (Dev Mode)'}`);
    console.log(`📁 File Uploads: ${fs.existsSync(uploadsDir) ? 'READY' : 'ERROR'} (${uploadsDir})`);
    console.log('\n🎯 Available API Endpoints:');
    console.log('   📝 Authentication: /api/auth');
    console.log('   🎪 Event Management: /api/host (with staff assignment)');
    console.log('   🎫 Ticket Booking: /api/attendee');
    console.log('   👨‍💼 Staff Operations: /api/staff');
    console.log('   👥 User Management: /api/users');
    console.log('   💳 Payment Processing: /api/payments');
    console.log('   🚀 User Onboarding: /api/onboarding');
    console.log('   🌐 Public Events: /api/events');
    console.log('   📁 File Uploads: /uploads');
    console.log('\n🎯 Enhanced Features:');
    console.log(`   ${realtimeService ? '✅' : '❌'} Real-time notifications (Socket.IO)`);
    console.log(`   ${aiRoutes ? '✅' : '❌'} AI recommendations & dynamic pricing`);
    console.log(`   ${enhancedStaffRoutes ? '✅' : '❌'} Enhanced staff dashboard`);
    console.log(`   ${userRoutes ? '✅' : '⚠️ '} User management (${userRoutes ? 'Full' : 'Limited'} functionality)`);
    console.log('   ✅ Staff assignment & management');
    console.log('   ✅ File upload & static serving');
    console.log('   ✅ Advanced security middleware');
    console.log(`   ${isProduction ? '✅' : '⚠️ '} Rate limiting & API protection`);
    
    if (!isProduction) {
        console.log('\n🔧 Development Mode Features:');
        console.log('   ⚠️  Rate limiting disabled for easy testing');
        console.log('   🔍 Enhanced error logging with stack traces');
        console.log('   📊 Request debugging enabled');
        console.log('   🛠️  Debug routes available:');
        console.log('      - /debug/routes (Route listing)');
        console.log('      - /debug/uploads (File system info)');
    }
    
    console.log('\n📋 Quick Links:');
    console.log(`   📚 API Documentation: http://localhost:${PORT}/api/health`);
    console.log(`   📊 System Status: http://localhost:${PORT}/api/status`);
    console.log(`   🔧 Debug Route Info: http://localhost:${PORT}/debug/routes`);
    console.log(`   📁 Upload Debug: http://localhost:${PORT}/debug/uploads`);
    console.log('='.repeat(80) + '\n');
});

// Export for testing
module.exports = { app, server };
