import React, { useState, useRef } from 'react';
import { CreditCard, Wifi, Edit, Plus, Trash2, LayoutTemplate, Coffee, Printer, Bluetooth, Building2, PaintBucket, CloudSun, ShieldAlert, RefreshCw, Camera, Upload, Image as ImageIcon, X } from 'lucide-react';
import { StoreProfile, MenuItem, Table } from '../types';
import { formatCurrency, getCurrencyConfig, convertCurrency } from '../lib/utils';
import { LegalDocsView } from './LegalDocs';
import { SubscriptionView } from './SubscriptionView';
import { ConfirmModal } from './ConfirmModal';

interface SettingsViewProps {
    storeProfile: StoreProfile;
    onUpdateProfile: (p: StoreProfile) => void;
    menu: MenuItem[];
    onUpdateMenu: (m: MenuItem[]) => void;
    tables: Table[];
    onUpdateTables: (t: Table[]) => void;
}

type Tab = 'profile' | 'menu' | 'floor' | 'hardware' | 'subscription' | 'legal' | 'about';

const SettingsView: React.FC<SettingsViewProps> = ({ 
    storeProfile, onUpdateProfile, 
    menu, onUpdateMenu,
    tables, onUpdateTables
}) => {
  const [activeTab, setActiveTab] = useState<Tab>('profile');

  // --- Custom Currency State ---
  const PRESET_CURRENCIES = ['USD', 'KRW', 'NPR', 'EUR', 'INR'];
  const isPresetCurrency = PRESET_CURRENCIES.includes(storeProfile.currency);

  const [customCurrencyCode, setCustomCurrencyCode] = useState(() => {
    return isPresetCurrency ? 'CAD' : storeProfile.currency;
  });
  const [customCurrencySymbol, setCustomCurrencySymbol] = useState(() => {
    if (isPresetCurrency) return 'C$';
    try {
      const saved = localStorage.getItem('pico_custom_currencies');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed[storeProfile.currency]) return parsed[storeProfile.currency].symbol;
      }
    } catch (e) {
      // ignore
    }
    return 'C$';
  });
  const [customCurrencyDecimals, setCustomCurrencyDecimals] = useState<number>(() => {
    if (isPresetCurrency) return 2;
    try {
      const saved = localStorage.getItem('pico_custom_currencies');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed[storeProfile.currency]) return parsed[storeProfile.currency].decimals;
      }
    } catch (e) {
      // ignore
    }
    return 2;
  });

  const handleSaveCustomCurrency = (code: string, symbol: string, rate: number, decimals: number) => {
    const cleanCode = code.trim().toUpperCase() || 'CUSTOM';
    const cleanSymbol = symbol.trim() || '$';
    const cleanRate = Number(rate) || 1.0;
    
    try {
      const saved = localStorage.getItem('pico_custom_currencies');
      const parsed = saved ? JSON.parse(saved) : {};
      parsed[cleanCode] = { rate: cleanRate, symbol: cleanSymbol, decimals };
      localStorage.setItem('pico_custom_currencies', JSON.stringify(parsed));
    } catch (e) {
      console.error(e);
    }

    onUpdateProfile({
      ...storeProfile,
      currency: cleanCode
    });
  };
  
  // Menu Editor State
  const [editingItem, setEditingItem] = useState<Partial<MenuItem> | null>(null);
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState<'coffee' | 'beverage' | 'dessert' | 'meal'>('coffee');
  const [formPrice, setFormPrice] = useState('');
  const [formCost, setFormCost] = useState('');
  const [formStock, setFormStock] = useState('');
  const [formImage, setFormImage] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const currencyConfig = getCurrencyConfig(storeProfile.currency);

  const openNewItemModal = () => {
    setFormError(null);
    setFormName('');
    setFormCategory('coffee');
    setFormPrice('');
    setFormCost('');
    setFormStock('50');
    setFormImage('');
    setEditingItem({});
  };

  const openEditItemModal = (item: MenuItem) => {
    setFormError(null);
    setFormName(item.name);
    setFormCategory(item.category);
    setFormPrice(String(convertCurrency(item.price, storeProfile.currency)));
    setFormCost(String(convertCurrency(item.cost, storeProfile.currency)));
    setFormStock(String(item.stock));
    setFormImage(item.image || '');
    setEditingItem(item);
  };

  // Custom Confirmation Modal State
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    onConfirm: () => void;
    isDanger?: boolean;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {}
  });

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
        const img = new globalThis.Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            const MAX_WIDTH = 300;
            const MAX_HEIGHT = 300;
            let width = img.width;
            let height = img.height;

            if (width > height) {
                if (width > MAX_WIDTH) {
                    height *= MAX_WIDTH / width;
                    width = MAX_WIDTH;
                }
            } else {
                if (height > MAX_HEIGHT) {
                    width *= MAX_HEIGHT / height;
                    height = MAX_HEIGHT;
                }
            }

            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.drawImage(img, 0, 0, width, height);
                const compressedBase64 = canvas.toDataURL('image/jpeg', 0.82);
                setFormImage(compressedBase64);
                setEditingItem(prev => prev ? { ...prev, image: compressedBase64 } : null);
            }
        };
        img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  // Floor Plan State
  const floorRef = useRef<HTMLDivElement>(null);
  const [draggingTable, setDraggingTable] = useState<number | null>(null);
  const floorCount = storeProfile.floorCount !== undefined ? storeProfile.floorCount : 3;

  // Hardware State
  const [connectedPrinter, setConnectedPrinter] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);

  // --- Menu Handlers ---
  const handleSaveItem = () => {
    if (!editingItem) return;
    const trimmedName = formName.trim();
    const localPrice = parseFloat(formPrice);
    const localCost = formCost.trim() === '' ? 0 : parseFloat(formCost);
    const parsedStock = formStock.trim() === '' ? 0 : parseInt(formStock, 10);

    if (!trimmedName) {
      setFormError('Please enter an item name.');
      return;
    }
    if (isNaN(localPrice) || localPrice <= 0) {
      setFormError('Please enter a valid selling price greater than 0.');
      return;
    }
    if (isNaN(localCost) || localCost < 0) {
      setFormError('Cost must be 0 or greater.');
      return;
    }

    // Store prices directly in the store's active currency (no USD rate conversion)
    const directPrice = currencyConfig.decimals === 0 ? Math.round(localPrice) : Number(localPrice.toFixed(currencyConfig.decimals));
    const directCost = currencyConfig.decimals === 0 ? Math.round(localCost) : Number(localCost.toFixed(currencyConfig.decimals));
    const safeStock = isNaN(parsedStock) ? 0 : Math.max(0, parsedStock);

    if (editingItem.id) {
        // Edit existing
        onUpdateMenu(menu.map(item => item.id === editingItem.id ? {
            ...item,
            name: trimmedName,
            category: formCategory,
            price: directPrice,
            cost: directCost,
            stock: safeStock,
            image: formImage || item.image || 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?auto=format&fit=crop&w=600&q=80'
        } : item));
    } else {
        // Create new
        const newItem: MenuItem = {
            id: crypto.randomUUID(),
            name: trimmedName,
            category: formCategory,
            price: directPrice,
            cost: directCost,
            stock: safeStock,
            color: 'bg-indigo-100',
            image: formImage || 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?auto=format&fit=crop&w=600&q=80'
        };
        onUpdateMenu([...menu, newItem]);
    }
    setEditingItem(null);
    setFormError(null);
  };

  const handleDeleteItem = (id: string) => {
    setConfirmModal({
      isOpen: true,
      title: 'Delete Menu Item',
      message: 'Are you sure you want to delete this menu item? This action cannot be undone.',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      isDanger: true,
      onConfirm: () => {
        onUpdateMenu(menu.filter(item => item.id !== id));
        setConfirmModal(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  // --- Floor Plan Handlers ---
  const handleAddTable = () => {
      const newId = Math.max(...tables.map(t => t.id), 0) + 1;
      const colIndex = tables.length % 4;
      const rowOffset = Math.floor(tables.length / 4) % 2;
      const defaultY = floorCount === 3 ? 72 + rowOffset * 10 : floorCount === 2 ? 58 + rowOffset * 14 : 20 + rowOffset * 25;
      onUpdateTables([...tables, { 
          id: newId, 
          label: `T-${newId}`, 
          x: 15 + colIndex * 20, 
          y: defaultY, 
          status: 'empty' 
      }]);
  };

  const handleClearTables = () => {
      setConfirmModal({
        isOpen: true,
        title: 'Clear Floor Layout',
        message: 'Are you sure you want to remove all tables from the floor plan?',
        confirmText: 'Clear All',
        cancelText: 'Cancel',
        isDanger: true,
        onConfirm: () => {
          onUpdateTables([]);
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
        }
      });
  };

  const handleRemoveTable = (id: number) => {
      setConfirmModal({
        isOpen: true,
        title: 'Remove Table',
        message: 'Are you sure you want to delete this table? Customers sitting at this table will be unassigned.',
        confirmText: 'Remove',
        cancelText: 'Cancel',
        isDanger: true,
        onConfirm: () => {
          onUpdateTables(tables.filter(t => t.id !== id));
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
        }
      });
  };

  const handleDragStart = (e: React.MouseEvent | React.TouchEvent, id: number) => {
      setDraggingTable(id);
  };

  const handleDragMove = (e: React.MouseEvent | React.TouchEvent) => {
      if (draggingTable === null || !floorRef.current) return;

      const rect = floorRef.current.getBoundingClientRect();
      const clientX = 'touches' in e ? e.touches[0].clientX : (e as React.MouseEvent).clientX;
      const clientY = 'touches' in e ? e.touches[0].clientY : (e as React.MouseEvent).clientY;

      // Calculate percentage relative to container
      let x = ((clientX - rect.left) / rect.width) * 100;
      let y = ((clientY - rect.top) / rect.height) * 100;

      // Constrain
      x = Math.max(0, Math.min(90, x)); // 90 to allow width of table
      y = Math.max(0, Math.min(90, y));

      onUpdateTables(tables.map(t => t.id === draggingTable ? { ...t, x, y } : t));
  };

  const handleDragEnd = () => {
      setDraggingTable(null);
  };

  // --- Hardware Handlers ---
  const connectPrinter = async () => {
    setIsScanning(true);
    try {
        // Fix: Cast navigator to any to avoid TS error with bluetooth
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const nav = navigator as any;
        
        if (!nav.bluetooth) {
            alert("Web Bluetooth is not supported in this browser. Try using Chrome or Edge.");
            setIsScanning(false);
            return;
        }

        const device = await nav.bluetooth.requestDevice({
            acceptAllDevices: true,
            optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb'] // Standard 16-bit UUID for Print Service
        });
        
        if (device) {
            setConnectedPrinter(device.name || "Unknown Printer");
        }
    } catch (error) {
        console.error("Bluetooth Error:", error);
        // User cancelled or error
    } finally {
        setIsScanning(false);
    }
  };

  return (
    <div className="h-full overflow-hidden bg-gray-50 flex flex-col"
         onMouseMove={draggingTable !== null ? (e) => handleDragMove(e) : undefined}
         onMouseUp={handleDragEnd}
         onTouchMove={draggingTable !== null ? (e) => handleDragMove(e) : undefined}
         onTouchEnd={handleDragEnd}
    >
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 py-3 sm:px-6 sm:py-4 flex flex-col lg:flex-row lg:justify-between lg:items-center gap-3 shrink-0">
         <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Store Settings</h1>
         
         {/* Responsive Horizontal Scrollable Tabs on Mobile/Tablet */}
         <div className="flex gap-1.5 overflow-x-auto pb-1 lg:pb-0 whitespace-nowrap -mx-4 px-4 sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            <button 
                onClick={() => setActiveTab('profile')}
                className={`px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg font-bold text-xs sm:text-sm transition duration-200 ${activeTab === 'profile' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20' : 'text-gray-600 hover:bg-gray-100'}`}
            >
                Profile
            </button>
            <button 
                onClick={() => setActiveTab('menu')}
                className={`px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg font-bold text-xs sm:text-sm transition duration-200 ${activeTab === 'menu' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20' : 'text-gray-600 hover:bg-gray-100'}`}
            >
                Menu
            </button>
            <button 
                onClick={() => setActiveTab('floor')}
                className={`px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg font-bold text-xs sm:text-sm transition duration-200 ${activeTab === 'floor' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20' : 'text-gray-600 hover:bg-gray-100'}`}
            >
                Floor
            </button>
            <button 
                onClick={() => setActiveTab('hardware')}
                className={`px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg font-bold text-xs sm:text-sm transition duration-200 flex items-center gap-1 ${activeTab === 'hardware' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20' : 'text-gray-600 hover:bg-gray-100'}`}
            >
                Hardware
            </button>
            <button 
                onClick={() => setActiveTab('subscription')}
                className={`px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg font-bold text-xs sm:text-sm transition duration-200 flex items-center gap-1 ${activeTab === 'subscription' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20' : 'text-gray-600 hover:bg-gray-100'}`}
            >
                Subscription
            </button>
            <button 
                onClick={() => setActiveTab('legal')}
                className={`px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg font-bold text-xs sm:text-sm transition duration-200 flex items-center gap-1 ${activeTab === 'legal' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20' : 'text-gray-600 hover:bg-gray-100'}`}
            >
                Legal
            </button>
            <button 
                onClick={() => setActiveTab('about')}
                className={`px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg font-bold text-xs sm:text-sm transition duration-200 ${activeTab === 'about' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20' : 'text-gray-600 hover:bg-gray-100'}`}
            >
                About
            </button>
         </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        <div className="max-w-5xl mx-auto">
            
            {/* PROFILE TAB */}
            {activeTab === 'profile' && (
                <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2">
                   <div className="flex items-center justify-between">
                        <div>
                            <h2 className="text-xl font-bold text-gray-800">General Information</h2>
                            <p className="text-sm text-gray-500">Update your store details visible on receipts.</p>
                        </div>
                        <div className="flex items-center gap-2 text-green-600 bg-green-50 px-3 py-1 rounded-full text-xs font-bold">
                            <Wifi size={14} /> Online
                        </div>
                   </div>

                   <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">Store Name</label>
                                <input 
                                    type="text" 
                                    value={storeProfile.name}
                                    onChange={(e) => onUpdateProfile({...storeProfile, name: e.target.value})}
                                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">Location</label>
                                <input 
                                    type="text" 
                                    value={storeProfile.location}
                                    onChange={(e) => onUpdateProfile({...storeProfile, location: e.target.value})}
                                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                            </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                           <div>
                              <label className="block text-sm font-medium text-gray-700 mb-2">Currency</label>
                              <select 
                                value={['USD', 'KRW', 'NPR', 'EUR', 'INR'].includes(storeProfile.currency) ? storeProfile.currency : 'CUSTOM'}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === 'CUSTOM') {
                                    const code = customCurrencyCode || 'CUSTOM';
                                    handleSaveCustomCurrency(code, customCurrencySymbol || '$', 1.0, customCurrencyDecimals);
                                  } else {
                                    onUpdateProfile({...storeProfile, currency: val});
                                  }
                                }}
                                className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                              >
                                <option value="USD">USD (US Dollar - $)</option>
                                <option value="KRW">KRW (Korean Won - ₩)</option>
                                <option value="NPR">NPR (Nepalese Rupee - Rs.)</option>
                                <option value="INR">INR (Indian Rupee - ₹)</option>
                                <option value="EUR">EUR (Euro - €)</option>
                                <option value="CUSTOM">Custom (Custom Input)</option>
                              </select>
                           </div>
                           <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">Tax Rate (%)</label>
                                <input 
                                    type="number" 
                                    value={storeProfile.taxRate}
                                    onChange={(e) => onUpdateProfile({...storeProfile, taxRate: Number(e.target.value)})}
                                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                           </div>
                        </div>

                        {/* Custom Currency Settings Form */}
                        {!['USD', 'KRW', 'NPR', 'EUR', 'INR'].includes(storeProfile.currency) && (
                          <div className="bg-indigo-50/40 p-5 rounded-2xl border border-indigo-100 space-y-4 animate-in fade-in slide-in-from-top-2 duration-200">
                            <div className="flex items-center justify-between">
                              <h4 className="text-sm font-black text-indigo-900">Custom Currency Settings</h4>
                              <span className="text-[10px] bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-bold">Active: {storeProfile.currency}</span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Currency Code</label>
                                <input 
                                  type="text"
                                  placeholder="e.g. CAD, GBP, AUD"
                                  value={customCurrencyCode}
                                  onChange={(e) => {
                                    const code = e.target.value.toUpperCase().slice(0, 8);
                                    setCustomCurrencyCode(code);
                                    handleSaveCustomCurrency(code, customCurrencySymbol, 1.0, customCurrencyDecimals);
                                  }}
                                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-gray-200 bg-white font-mono focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Currency Symbol</label>
                                <input 
                                  type="text"
                                  placeholder="e.g. C$, £, A$"
                                  value={customCurrencySymbol}
                                  onChange={(e) => {
                                    const sym = e.target.value;
                                    setCustomCurrencySymbol(sym);
                                    handleSaveCustomCurrency(customCurrencyCode, sym, 1.0, customCurrencyDecimals);
                                  }}
                                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-gray-200 bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Decimal Places</label>
                                <select 
                                  value={customCurrencyDecimals}
                                  onChange={(e) => {
                                    const dec = Number(e.target.value);
                                    setCustomCurrencyDecimals(dec);
                                    handleSaveCustomCurrency(customCurrencyCode, customCurrencySymbol, 1.0, dec);
                                  }}
                                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-gray-200 bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                                >
                                  <option value={0}>0 (No decimals - e.g. ₩, Rs.)</option>
                                  <option value={2}>2 (Two decimals - e.g. $)</option>
                                </select>
                              </div>
                            </div>
                            <p className="text-xs text-indigo-700/80 leading-relaxed">
                              Configure any global currency! All menu prices, orders, and receipts are entered and displayed directly in your active currency without exchange rate conversion.
                            </p>
                          </div>
                        )}

                         {/* Theme Customization */}
                         <div>
                            <label className="block text-sm font-medium text-gray-700 mb-2 flex items-center gap-2"><PaintBucket size={16}/> Theme Color</label>
                            <div className="flex gap-3">
                                {['bg-indigo-600', 'bg-blue-600', 'bg-emerald-600', 'bg-rose-600', 'bg-slate-800'].map((color) => (
                                    <button
                                        key={color}
                                        onClick={() => onUpdateProfile({...storeProfile, themeColor: color})}
                                        className={`w-10 h-10 rounded-full ${color} shadow-md transition-transform hover:scale-110 flex items-center justify-center`}
                                    >
                                        {storeProfile.themeColor === color && <div className="w-4 h-4 bg-white rounded-full"></div>}
                                    </button>
                                ))}
                            </div>
                            <p className="text-xs text-gray-400 mt-2">Customize the POS sidebar and button colors.</p>
                        </div>
                   </div>

                   {/* Tax & Invoice Information */}
                   <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                        <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                             <Building2 size={18} className="text-gray-500"/> Tax & Invoice Information
                        </h3>
                        <div className="max-w-md">
                            <label className="block text-sm font-medium text-gray-700 mb-2">PAN / VAT Number</label>
                            <input 
                                type="text" 
                                value={storeProfile.panNumber || ''}
                                onChange={(e) => onUpdateProfile({...storeProfile, panNumber: e.target.value})}
                                placeholder="e.g. 300123456"
                                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none"
                            />
                            <p className="text-xs text-gray-400 mt-1">This number will appear on every printed receipt for tax compliance.</p>
                        </div>
                   </div>

                   {/* Pricing Plan - Removed as requested */}
                </div>
            )}

            {/* MENU EDITOR TAB */}
            {activeTab === 'menu' && (
                <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-xl font-bold text-gray-800">Menu Management</h2>
                            <p className="text-sm text-gray-500">
                                Add, edit, or remove items. Prices are entered in <strong>{storeProfile.currency} ({currencyConfig.symbol})</strong>.
                            </p>
                        </div>
                        <button 
                            onClick={openNewItemModal}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl font-bold flex items-center gap-2 shadow-md shadow-indigo-200 transition cursor-pointer"
                        >
                            <Plus size={18} /> Add Item
                        </button>
                    </div>

                    {/* Menu List */}
                    <div className="grid grid-cols-1 gap-4">
                        {menu.length === 0 ? (
                            <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-12 text-center space-y-3">
                                <div className="w-14 h-14 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center mx-auto">
                                    <Coffee size={28} />
                                </div>
                                <h3 className="text-base font-bold text-gray-800">No menu items yet</h3>
                                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                                    Your menu list is clean. Click &ldquo;Add Item&rdquo; to register your store&apos;s own drinks, meals, and prices in {storeProfile.currency}.
                                </p>
                                <button
                                    onClick={openNewItemModal}
                                    className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition cursor-pointer"
                                >
                                    <Plus size={16} /> Add First Item
                                </button>
                            </div>
                        ) : (
                        menu.map(item => (
                            <div key={item.id} className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center gap-4 group hover:border-indigo-300 transition">
                                <img src={item.image} alt={item.name} className="w-16 h-16 rounded-lg object-cover bg-gray-200 shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <h4 className="font-bold text-gray-900 truncate">{item.name}</h4>
                                    <p className="text-sm text-gray-500 capitalize">
                                        {item.category} • Cost: {formatCurrency(item.cost, storeProfile.currency)} • <span className={item.stock < 10 ? 'text-red-600 font-bold' : 'text-gray-600'}>Stock: {item.stock}</span>
                                    </p>
                                </div>
                                <div className="text-right mr-2 shrink-0">
                                    <p className="font-bold text-indigo-600">{formatCurrency(item.price, storeProfile.currency)}</p>
                                </div>
                                <div className="flex gap-1.5 shrink-0">
                                    <button 
                                        onClick={() => openEditItemModal(item)} 
                                        className="p-2 text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition cursor-pointer"
                                        title="Edit Item"
                                    >
                                        <Edit size={18} />
                                    </button>
                                    <button 
                                        onClick={() => handleDeleteItem(item.id)} 
                                        className="p-2 text-red-500 bg-red-50 hover:bg-red-100 rounded-lg transition cursor-pointer"
                                        title="Delete Item"
                                    >
                                        <Trash2 size={18} />
                                    </button>
                                </div>
                            </div>
                        ))
                        )}
                    </div>
                </div>
            )}

            {/* FLOOR PLAN TAB */}
            {activeTab === 'floor' && (
                <div className="space-y-6 h-full flex flex-col animate-in fade-in slide-in-from-bottom-2">
                    <div className="flex flex-col md:flex-row justify-between md:items-center gap-4 shrink-0">
                         <div>
                            <h2 className="text-xl font-bold text-gray-800">Floor Plan</h2>
                            <p className="text-sm text-gray-500">Drag tables to match your physical store layout.</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                            {/* Floor Selection Segmented Control */}
                            <div className="bg-gray-100 p-1 rounded-xl flex items-center border border-gray-200">
                                <span className="text-xs font-bold text-gray-500 px-3 uppercase tracking-wider hidden sm:inline">Floors:</span>
                                {[1, 2, 3].map((f) => (
                                    <button
                                        key={f}
                                        onClick={() => onUpdateProfile({ ...storeProfile, floorCount: f as 1 | 2 | 3 })}
                                        className={`px-3.5 py-1.5 rounded-lg text-xs font-black transition-all duration-200 ${
                                            floorCount === f 
                                                ? 'bg-indigo-600 text-white shadow-sm' 
                                                : 'text-gray-600 hover:bg-gray-200 hover:text-gray-800'
                                        }`}
                                    >
                                        {f}F
                                    </button>
                                ))}
                            </div>

                            <button 
                                onClick={handleAddTable}
                                className="bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 px-4 py-2 rounded-xl font-bold flex items-center gap-2 shadow-sm transition"
                            >
                                <LayoutTemplate size={18} /> Add Table
                            </button>

                            {tables.length > 0 && (
                              <button 
                                  onClick={handleClearTables}
                                  className="bg-red-50 border border-red-200 hover:bg-red-100 text-red-600 px-4 py-2 rounded-xl font-bold flex items-center gap-2 shadow-sm transition"
                                  title="Remove all tables from floor plan"
                              >
                                  <Trash2 size={16} /> Clear All
                              </button>
                            )}
                        </div>
                    </div>

                    {/* Canvas */}
                    <div 
                        ref={floorRef}
                        className="bg-slate-200 rounded-xl shadow-inner border-2 border-slate-300 relative overflow-hidden flex-1 min-h-[500px]"
                        style={{ 
                            backgroundImage: 'radial-gradient(#cbd5e1 2px, transparent 2px)', 
                            backgroundSize: '30px 30px' 
                        }}
                    >
                        {/* Floor Boundary Dividers & Zone Labels */}
                        <div className="absolute inset-0 pointer-events-none select-none z-0">
                            {floorCount === 3 && (
                                <>
                                    {/* 3rd Floor Area Label */}
                                    <div className="absolute top-3 left-4 bg-slate-300/60 text-slate-700 backdrop-blur-[2px] px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest border border-slate-400/20 shadow-sm">
                                        3F (3rd Floor)
                                    </div>

                                    {/* Divider between 3F and 2F */}
                                    <div className="absolute top-[33.3%] left-0 right-0 border-t-2 border-dashed border-slate-300 flex justify-end">
                                        <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest mr-4 -mt-2.5 bg-slate-200 px-1.5 py-0.5 rounded shadow-sm border border-slate-300/40">3F / 2F Boundary</span>
                                    </div>

                                    {/* 2nd Floor Area Label */}
                                    <div className="absolute top-[36%] left-4 bg-slate-300/60 text-slate-700 backdrop-blur-[2px] px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest border border-slate-400/20 shadow-sm">
                                        2F (2nd Floor)
                                    </div>

                                    {/* Divider between 2F and 1F */}
                                    <div className="absolute top-[66.6%] left-0 right-0 border-t-2 border-dashed border-slate-300 flex justify-end">
                                        <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest mr-4 -mt-2.5 bg-slate-200 px-1.5 py-0.5 rounded shadow-sm border border-slate-300/40">2F / 1F Boundary</span>
                                    </div>

                                    {/* 1st Floor Area Label */}
                                    <div className="absolute top-[69%] left-4 bg-slate-300/60 text-slate-700 backdrop-blur-[2px] px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest border border-slate-400/20 shadow-sm">
                                        1F (1st Floor / Reception)
                                    </div>
                                </>
                            )}

                            {floorCount === 2 && (
                                <>
                                    {/* 2nd Floor Area Label */}
                                    <div className="absolute top-3 left-4 bg-slate-300/60 text-slate-700 backdrop-blur-[2px] px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest border border-slate-400/20 shadow-sm">
                                        2F (2nd Floor)
                                    </div>

                                    {/* Divider between 2F and 1F */}
                                    <div className="absolute top-[50%] left-0 right-0 border-t-2 border-dashed border-slate-300 flex justify-end">
                                        <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest mr-4 -mt-2.5 bg-slate-200 px-1.5 py-0.5 rounded shadow-sm border border-slate-300/40">2F / 1F Boundary</span>
                                    </div>

                                    {/* 1st Floor Area Label */}
                                    <div className="absolute top-[53%] left-4 bg-slate-300/60 text-slate-700 backdrop-blur-[2px] px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest border border-slate-400/20 shadow-sm">
                                        1F (1st Floor / Reception)
                                    </div>
                                </>
                            )}

                            {floorCount === 1 && (
                                <div className="absolute top-3 left-4 bg-slate-300/60 text-slate-700 backdrop-blur-[2px] px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest border border-slate-400/20 shadow-sm">
                                    Single Floor Layout (1F)
                                </div>
                            )}
                        </div>

                        {tables.length === 0 ? (
                            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 z-10 pointer-events-none">
                                <div className="bg-white/90 backdrop-blur-sm border border-slate-200 rounded-2xl px-6 py-5 shadow-sm max-w-sm">
                                    <p className="text-sm font-bold text-slate-700">No tables added yet</p>
                                    <p className="text-xs text-slate-500 mt-1">
                                        Your floor plan is empty. Click &ldquo;Add Table&rdquo; above to add and arrange tables for your store.
                                    </p>
                                </div>
                            </div>
                        ) : tables.map(table => (
                            <div 
                                key={table.id}
                                onMouseDown={(e) => handleDragStart(e, table.id)}
                                onTouchStart={(e) => handleDragStart(e, table.id)}
                                className={`
                                    absolute w-24 h-24 bg-white rounded-full shadow-lg border-4 
                                    flex flex-col items-center justify-center cursor-move select-none
                                    transition-transform active:scale-110 active:shadow-2xl z-10
                                    ${draggingTable === table.id ? 'border-indigo-500 z-50' : 'border-gray-200'}
                                `}
                                style={{ 
                                    left: `${table.x}%`, 
                                    top: `${table.y}%`,
                                    // Adjust for center anchor point visually if needed, though simple % is easier for logic
                                }}
                            >
                                <Coffee size={20} className="text-gray-400 mb-1" />
                                <span className="font-bold text-gray-800">{table.label}</span>
                                <button 
                                    onClick={(e) => { e.stopPropagation(); handleRemoveTable(table.id); }}
                                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 shadow hover:bg-red-600"
                                    title="Remove Table"
                                >
                                    <Trash2 size={12} />
                                </button>
                            </div>
                        ))}

                        {/* Entrance Hint */}
                        <div className="absolute bottom-0 left-1/2 -translate-x-1/2 bg-slate-300 px-6 py-1 rounded-t-lg text-xs font-bold text-slate-500 uppercase">Entrance</div>
                    </div>
                    
                    <p className="text-center text-xs text-gray-400">Tips: Drag tables to position. Changes save automatically.</p>
                </div>
            )}

             {/* HARDWARE TAB */}
             {activeTab === 'hardware' && (
                <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2">
                     <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-xl font-bold text-gray-800">Hardware Connection</h2>
                            <p className="text-sm text-gray-500">Connect receipt printers and card readers.</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Printer Section */}
                        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between h-64">
                            <div>
                                <div className="flex items-center gap-3 mb-4">
                                    <div className="p-3 bg-blue-100 text-blue-600 rounded-xl"><Printer size={24} /></div>
                                    <div>
                                        <h3 className="font-bold text-gray-900">Receipt Printer</h3>
                                        <p className="text-sm text-gray-500">Bluetooth / USB / Network</p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 mb-2">
                                    <span className={`w-3 h-3 rounded-full ${connectedPrinter ? 'bg-green-500' : 'bg-gray-300'}`}></span>
                                    <span className="text-sm font-medium text-gray-700">
                                        {connectedPrinter ? `Connected: ${connectedPrinter}` : 'No printer connected'}
                                    </span>
                                </div>
                                <p className="text-xs text-gray-400">
                                    For iOS/Android Tablets: Use system settings to pair your printer first. Then use the standard "Print Invoice" button.
                                </p>
                            </div>
                            <button 
                                onClick={connectPrinter}
                                disabled={isScanning}
                                className="w-full bg-slate-900 hover:bg-black text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition"
                            >
                                {isScanning ? (
                                    <>Scanning...</>
                                ) : (
                                    <><Bluetooth size={18} /> Scan Bluetooth Printer (Web API)</>
                                )}
                            </button>
                        </div>

                         {/* Card Reader Placeholder */}
                         <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between h-64 opacity-60">
                            <div>
                                <div className="flex items-center gap-3 mb-4">
                                    <div className="p-3 bg-gray-100 text-gray-500 rounded-xl"><CreditCard size={24} /></div>
                                    <div>
                                        <h3 className="font-bold text-gray-900">Card Reader</h3>
                                        <p className="text-sm text-gray-500">Stripe / Square Terminal</p>
                                    </div>
                                </div>
                                <p className="text-sm text-gray-500">Coming Soon</p>
                            </div>
                            <button disabled={true} className="w-full bg-gray-200 text-gray-500 py-3 rounded-xl font-bold cursor-not-allowed">
                                Connect Reader
                            </button>
                        </div>
                    </div>
                </div>
             )}

            {/* ABOUT TAB */}
            {activeTab === 'about' && (
                <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2">
                    <div className="bg-white rounded-3xl shadow-xl border border-gray-100 overflow-hidden">
                        <div className="bg-gradient-to-br from-indigo-600 to-violet-700 p-12 text-white text-center relative">
                            <div className="relative z-10">
                                <div className="w-24 h-24 bg-white/20 backdrop-blur-md rounded-3xl mx-auto mb-6 flex items-center justify-center border border-white/20 shadow-inner">
                                    <CloudSun size={48} className="text-white" />
                                </div>
                                <h2 className="text-4xl font-black tracking-tight mb-2">Pico POS</h2>
                                <p className="text-indigo-100 text-lg font-light opacity-80">Version 2.4.0 (Enterprise Edition)</p>
                            </div>
                            
                            {/* Decorative elements */}
                            <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full -translate-y-1/2 translate-x-1/2 blur-3xl"></div>
                            <div className="absolute bottom-0 left-0 w-48 h-48 bg-indigo-400/20 rounded-full translate-y-1/2 -translate-x-1/2 blur-2xl"></div>
                        </div>
                        
                        <div className="p-12 space-y-10">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
                                <div className="space-y-4">
                                    <h3 className="text-xs font-black text-indigo-600 uppercase tracking-[0.2em]">Developer Information</h3>
                                    <div className="space-y-2">
                                        <p className="text-2xl font-bold text-gray-900">Himpower Pvt. Ltd.</p>
                                        <p className="text-gray-500 leading-relaxed">
                                            A leading technology solutions provider specializing in retail automation, 
                                            cloud-based POS systems, and business intelligence analytics.
                                        </p>
                                    </div>
                                    <div className="pt-4 flex flex-col gap-3">
                                        <div className="flex items-center gap-3 text-gray-600">
                                            <div className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center"><Building2 size={16}/></div>
                                            <span className="text-sm font-medium">Headquarters: Kathmandu, Nepal</span>
                                        </div>
                                        <div className="flex items-center gap-3 text-gray-600">
                                            <div className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center"><Wifi size={16}/></div>
                                            <span className="text-sm font-medium">
                                                Website:{" "}
                                                <a 
                                                    href="http://himpower.com.np" 
                                                    target="_blank" 
                                                    rel="noopener noreferrer" 
                                                    className="text-indigo-600 hover:text-indigo-800 hover:underline transition-all duration-200"
                                                >
                                                    himpower.com.np
                                                </a>
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                
                                <div className="space-y-4">
                                    <h3 className="text-xs font-black text-indigo-600 uppercase tracking-[0.2em]">Legal & Compliance</h3>
                                    <div className="bg-gray-50 rounded-2xl p-6 border border-gray-100">
                                        <p className="text-sm text-gray-600 leading-relaxed italic">
                                            "This software is the intellectual property of Himpower Pvt. Ltd. 
                                            Unauthorized duplication, distribution, or reverse engineering of this 
                                            product is strictly prohibited under international copyright laws."
                                        </p>
                                        <div className="mt-4 pt-4 border-t border-gray-200 flex justify-between items-center">
                                            <span className="text-[10px] font-bold text-gray-400 uppercase">License: Enterprise</span>
                                            <span className="text-[10px] font-bold text-gray-400 uppercase">ID: HP-POS-2026-X99</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            
                            <div className="pt-8 border-t border-gray-100 text-center">
                                <p className="text-xs text-gray-400 font-medium">© 2026 Himpower Pvt. Ltd. All Rights Reserved.</p>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* LEGAL TAB */}
            {activeTab === 'legal' && (
                <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-xl font-bold text-gray-800">Legal & Compliance</h2>
                            <p className="text-sm text-gray-500">Essential legal documents required for official application registration and licensing compliance.</p>
                        </div>
                    </div>
                    <LegalDocsView />
                </div>
            )}

            {/* SUBSCRIPTION TAB */}
            {activeTab === 'subscription' && (
                <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2">
                    <SubscriptionView 
                        storeProfile={storeProfile} 
                        onUpdateProfile={onUpdateProfile} 
                    />
                </div>
            )}

        </div>
      </div>

      {/* Menu Item Add/Edit Modal */}
      {editingItem && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-xl rounded-2xl shadow-2xl border border-gray-100 p-6 animate-in fade-in zoom-in-95 duration-200 my-auto">
            <div className="flex justify-between items-center mb-4 pb-3 border-b border-gray-100">
              <div>
                <h3 className="text-lg font-bold text-gray-900">
                  {editingItem.id ? 'Edit Menu Item' : 'Add New Menu Item'}
                </h3>
                <p className="text-xs text-gray-500">
                  Enter prices in {storeProfile.currency} ({currencyConfig.symbol})
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setEditingItem(null); setFormError(null); }}
                className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {formError && (
              <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Item Name</label>
                <input 
                    placeholder="e.g. Iced Americano" 
                    value={formName}
                    onChange={e => setFormName(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Category</label>
                <select 
                    value={formCategory}
                    onChange={e => setFormCategory(e.target.value as any)}
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                >
                    <option value="coffee">Coffee</option>
                    <option value="beverage">Beverage</option>
                    <option value="dessert">Dessert</option>
                    <option value="meal">Meal</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">
                  Selling Price ({storeProfile.currency} / {currencyConfig.symbol})
                </label>
                <input 
                    type="number" 
                    step="any"
                    min="0"
                    placeholder={storeProfile.currency === 'NPR' ? 'e.g. 170' : 'e.g. 4.50'}
                    value={formPrice}
                    onChange={e => setFormPrice(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-sm font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">
                  Ingredient Cost ({storeProfile.currency} / {currencyConfig.symbol})
                </label>
                <input 
                    type="number" 
                    step="any"
                    min="0"
                    placeholder={storeProfile.currency === 'NPR' ? 'e.g. 60' : 'e.g. 1.20'}
                    value={formCost}
                    onChange={e => setFormCost(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-sm font-mono"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-gray-600 mb-1">Stock Quantity</label>
                <input 
                    type="number" 
                    min="0"
                    placeholder="e.g. 50" 
                    value={formStock}
                    onChange={e => setFormStock(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                />
              </div>
              <div className="md:col-span-2 flex flex-col sm:flex-row items-center gap-4 border border-dashed border-indigo-200 bg-indigo-50/20 p-4 rounded-xl">
                  {formImage ? (
                      <div className="relative group shrink-0">
                          <img 
                              src={formImage} 
                              alt="Preview" 
                              className="w-20 h-20 rounded-xl object-cover bg-gray-100 border border-indigo-100 shadow-sm"
                          />
                          <button 
                              type="button"
                              onClick={() => setFormImage('')}
                              className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-red-500 text-white text-[10px] rounded-full flex items-center justify-center hover:bg-red-600 transition"
                              title="Remove image"
                          >
                              X
                          </button>
                      </div>
                  ) : (
                      <div className="w-20 h-20 rounded-xl bg-indigo-50/50 border border-indigo-100/50 flex flex-col items-center justify-center text-indigo-400 shrink-0">
                          <ImageIcon size={24} />
                          <span className="text-[9px] font-bold mt-1">No Image</span>
                      </div>
                  )}

                  <div className="flex-1 w-full space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                          <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all duration-200 active:scale-95 cursor-pointer"
                          >
                              <Camera size={14} />
                              Take Photo & Upload
                          </button>
                          <span className="text-[10px] text-gray-400 font-medium">Supports mobile camera or photo library</span>
                          <input 
                              type="file"
                              ref={fileInputRef}
                              onChange={handleImageUpload}
                              accept="image/*"
                              className="hidden"
                          />
                      </div>
                      <div className="relative">
                          <input 
                              placeholder="Or paste direct image URL address" 
                              value={formImage}
                              onChange={e => setFormImage(e.target.value)}
                              className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-xs"
                          />
                      </div>
                  </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-gray-100">
                <button 
                  type="button"
                  onClick={() => { setEditingItem(null); setFormError(null); }} 
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-xl text-sm font-semibold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button 
                  type="button"
                  onClick={handleSaveItem} 
                  className="px-6 py-2 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 text-sm shadow-md shadow-indigo-200 transition cursor-pointer"
                >
                  Save Item
                </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal 
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        message={confirmModal.message}
        confirmText={confirmModal.confirmText}
        cancelText={confirmModal.cancelText}
        isDanger={confirmModal.isDanger}
        onConfirm={confirmModal.onConfirm}
        onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};

export default SettingsView;