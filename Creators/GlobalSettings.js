const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const globalSettingsSchema = new Schema({
    key: {
        type: String,
        required: true,
        unique: true,
        default: 'main_config'
    },
    isMaintenance: {
        type: Boolean,
        default: false
    },
    isNewestCreatorsFirst: {
        type: Boolean,
        default: false
    },
    // Ranking system (edited from the admin page)
    rankingMode: {
        type: String,
        enum: ['shadow', 'live'],
        default: 'shadow'
    },
    rankingConfig: {
        type: Schema.Types.Mixed,
        default: {}
    }
}, { timestamps: true });

module.exports = mongoose.model('GlobalSettings', globalSettingsSchema);
