// backend/models/Event.js
const mongoose = require('mongoose');

const eventSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'Event title is required'],
    trim: true,
    maxLength: [200, 'Title cannot exceed 200 characters']
  },
  description: {
    type: String,
    required: [true, 'Description is required'],
    maxLength: [2000, 'Description cannot exceed 2000 characters']
  },
  bannerImageUrl: {
    type: String,
    default: 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=400&h=200&fit=crop&crop=center'
  },
  category: {
    type: String,
    required: [true, 'Category is required'],
    enum: {
      values: [
        'tech-meetups',
        'workshops-training', 
        'open-mic-comedy',
        'fitness-bootcamp',
        'conferences',
        'networking',
        'music-concerts',
        'sports',
        'art-exhibitions',
        'business',
        'other'
      ],
      message: 'Please select a valid category'
    }
  },
  location: {
    venue: {
      type: String,
      required: [true, 'Venue is required'],
      trim: true
    },
    address: {
      type: String,
      required: [true, 'Address is required'],
      trim: true
    },
    city: {
      type: String,
      required: [true, 'City is required'],
      trim: true
    },
    state: {
      type: String,
      trim: true
    },
    zipCode: {
      type: String,
      trim: true
    }
  },
  startDateTime: {
    type: Date,
    required: [true, 'Start date is required'],
    validate: {
      validator: function(value) {
        return value > new Date();
      },
      message: 'Start date must be in the future'
    }
  },
  endDateTime: {
    type: Date,
    required: [true, 'End date is required'],
    validate: {
      validator: function(value) {
        return value > this.startDateTime;
      },
      message: 'End date must be after start date'
    }
  },
  pricing: {
    isFree: {
      type: Boolean,
      default: false
    },
    price: {
      type: Number,
      min: [0, 'Price cannot be negative'],
      required: function() { 
        return !this.pricing?.isFree; 
      }
    },
    currency: {
      type: String,
      default: 'INR',
      enum: ['INR', 'USD', 'EUR']
    },
    basePrice: {
      type: Number
    },
    enableDynamicPricing: {
      type: Boolean,
      default: false
    },
    minPrice: {
      type: Number
    },
    maxPrice: {
      type: Number
    },
    lastPriceUpdate: {
      type: Date
    }
  },
  capacity: {
    type: Number,
    required: [true, 'Capacity is required'],
    min: [1, 'Capacity must be at least 1'],
    max: [10000, 'Capacity cannot exceed 10,000']
  },
  ticketsSold: {
    type: Number,
    default: 0,
    min: 0
  },
  host: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Host is required']
  },
  assignedStaff: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  status: {
    type: String,
    enum: {
      values: ['draft', 'published', 'cancelled', 'completed'],
      message: 'Please select a valid status'
    },
    default: 'published'
  }
}, { 
  timestamps: true 
});

// Indexes for performance
eventSchema.index({ startDateTime: 1 });
eventSchema.index({ category: 1 });
eventSchema.index({ 'location.city': 1 });
eventSchema.index({ host: 1 });
eventSchema.index({ assignedStaff: 1 });
eventSchema.index({ status: 1 });

// Virtual fields
eventSchema.virtual('isAvailable').get(function() {
  return this.ticketsSold < this.capacity && this.status === 'published';
});

eventSchema.virtual('ticketsRemaining').get(function() {
  return Math.max(0, this.capacity - this.ticketsSold);
});

eventSchema.virtual('pricing.priceChangePercent').get(function() {
  if (this.pricing.basePrice && this.pricing.price) {
    return ((this.pricing.price - this.pricing.basePrice) / this.pricing.basePrice * 100).toFixed(2);
  }
  return 0;
});

// Middleware to set base price on creation
eventSchema.pre('save', function(next) {
  if (this.isNew && this.pricing && this.pricing.price && !this.pricing.basePrice) {
    this.pricing.basePrice = this.pricing.price;
  }
  next();
});

// Validate event duration
eventSchema.pre('save', function(next) {
  if (this.startDateTime && this.endDateTime) {
    const duration = this.endDateTime - this.startDateTime;
    const thirtyMinutes = 30 * 60 * 1000; // 30 minutes in milliseconds
    
    if (duration < thirtyMinutes) {
      return next(new Error('Event must be at least 30 minutes long'));
    }
  }
  next();
});

module.exports = mongoose.model('Event', eventSchema);
