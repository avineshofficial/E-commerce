import React, { useState, useEffect } from 'react';
import { db } from '../../config/firebase';
import { collection, getDocs, addDoc, doc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import AdminSidebar from '../../components/admin/AdminSidebar';
import { FaSearch, FaTrash, FaPlus, FaMinus, FaPrint, FaCalculator, FaTimes, FaEye, FaWeight, FaRupeeSign } from 'react-icons/fa';
import '../../styles/Billing.css';
import '../../styles/Form.css';

const Billing = () => {
  const navigate = useNavigate();
  
  // Data State
  const [products, setProducts] = useState([]);
  const [cart, setCart] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);

  // Bill Settings
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [discountVal, setDiscountVal] = useState(0); 
  const [gstRate, setGstRate] = useState(0);              
  const [showPreview, setShowPreview] = useState(false);

  // Variant & Manual Entry Selection State
  const [showVariantModal, setShowVariantModal] = useState(false);
  const [tempProduct, setTempProduct] = useState(null);
  
  // Manual Size & Price Input - Always Visible
  const [manualSize, setManualSize] = useState('');
  const [manualUnit, setManualUnit] = useState('g');
  const [manualPrice, setManualPrice] = useState('');

  // Load Inventory
  useEffect(() => {
    const fetchProducts = async () => {
      try {
        const snap = await getDocs(collection(db, "products_collection"));
        setProducts(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      } catch (err) { console.error(err); }
    };
    fetchProducts();
  }, []);

  const filteredProducts = products.filter(p => 
    p.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
    (p.category && p.category.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  // --- LOGIC ---

  const handleProductClick = (product) => {
    setManualSize('');
    setManualPrice('');
    setManualUnit('g');
    
    if (product.variants && product.variants.length > 0) {
      setTempProduct(product);
      setShowVariantModal(true);
    } else {
      addItemToCart(product, null, 1);
    }
  };

  const handleSelectVariant = (variant) => {
    addItemToCart(tempProduct, variant, 1);
    closeModal();
  };

  // Function to add manual custom item
  const handleAddManualItem = () => {
    if (!manualSize || isNaN(manualSize) || parseFloat(manualSize) <= 0) {
      alert('Please enter a valid size');
      return;
    }
    
    if (!manualPrice || isNaN(manualPrice) || parseFloat(manualPrice) <= 0) {
      alert('Please enter a valid price');
      return;
    }

    // Convert size to grams if needed
    let sizeInGrams = parseFloat(manualSize);
    if (manualUnit === 'kg') {
      sizeInGrams = sizeInGrams * 1000;
    }

    // Create custom variant object
    const customVariant = {
      unit: `Custom ${manualSize}${manualUnit}`,
      price: parseFloat(manualPrice),
      stock: 9999,
      discount: 0,
      customSize: sizeInGrams,
      customPrice: parseFloat(manualPrice),
      isManual: true
    };

    // Add to cart
    addItemToCart(tempProduct, customVariant, 1);
    closeModal();
  };

  const addItemToCart = (product, selectedVariant, quantity = 1) => {
    const variantIdSuffix = selectedVariant ? `-${selectedVariant.unit}` : '';
    const isManual = selectedVariant && selectedVariant.isManual;
    const cartId = product.id + variantIdSuffix + (isManual ? `-manual-${Date.now()}` : '');

    const unit = selectedVariant ? selectedVariant.unit : product.unit || 'Std';
    const price = selectedVariant ? Number(selectedVariant.price) : Number(product.price);
    const stock = selectedVariant ? Number(selectedVariant.stock) : Number(product.stock_quantity);

    const prodDiscount = selectedVariant ? Number(selectedVariant.discount || 0) : 0;
    const finalPrice = Math.round(price - (price * prodDiscount / 100));

    if (!isManual && stock < quantity) return alert(`Not enough stock! Only ${stock} left.`);

    const existing = cart.find(c => c.cartId === cartId);
    if (existing) {
      const newTotalQty = existing.quantity + quantity;
      if (!isManual && newTotalQty > stock) return alert("Stock Limit Reached");
      
      setCart(cart.map(i => i.cartId === cartId ? { ...i, quantity: newTotalQty } : i));
    } else {
      setCart([...cart, {
        ...product, 
        cartId, 
        realId: product.id,
        unit, 
        price: finalPrice, 
        originalPrice: price, 
        quantity: quantity,
        isManual: isManual || false,
        customSize: selectedVariant?.customSize,
        customPrice: selectedVariant?.customPrice
      }]);
    }
  };

  const updateQty = (cartId, change) => {
    setCart(prev => prev.map(item => {
      if (item.cartId === cartId) {
        const newQty = Math.max(0, item.quantity + change);
        return newQty === 0 ? null : { ...item, quantity: newQty };
      }
      return item;
    }).filter(Boolean));
  };

  const removeFromBill = (cartId) => setCart(cart.filter(c => c.cartId !== cartId));

  const closeModal = () => {
    setShowVariantModal(false);
    setTempProduct(null);
    setManualSize('');
    setManualPrice('');
    setManualUnit('g');
  };

  // --- CALCULATION & BILLING ---
  const subTotal = cart.reduce((acc, item) => acc + (item.price * item.quantity), 0);
  const discountAmt = Math.round( (subTotal * discountVal) / 100 ); 
  const taxableValue = subTotal - discountAmt;
  const taxAmt = Math.round((taxableValue * gstRate) / 100);
  const grandTotal = taxableValue + taxAmt;

  const processOrder = async () => {
    if (cart.length === 0) return;
    setLoading(true);

    try {
      const orderPayload = {
        user_id: 'admin_pos',
        shipping_details: {
          fullName: customerName || 'Walk-in',
          houseNo: 'Counter Sale', roadName: '', city: 'Madurai', pincode: '', label: 'POS'
        },
        user_phone: customerPhone || 'N/A', 
        user_email: '',
        items: cart,
        subtotal: subTotal,
        discount_details: { code: 'MANUAL', percent: discountVal, amount: discountAmt },
        shipping_cost: 0,
        tax_amount: taxAmt,
        total_amount: grandTotal,
        status: 'Delivered',
        payment_mode: paymentMode,
        date: serverTimestamp()
      };

      const docRef = await addDoc(collection(db, "orders_collection"), orderPayload);

      cart.forEach(async (item) => {
        if (!item.isManual) {
          try {
            const prodRef = doc(db, "products_collection", item.realId || item.id);
            await updateDoc(prodRef, {
              stock_quantity: increment(-item.quantity),
              sold_count: increment(item.quantity)
            });
          } catch(e) {}
        }
      });

      navigate(`/print-receipt/${docRef.id}`);

    } catch (e) {
      alert("Billing Failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="admin-container" style={{overflow:'hidden', height:'100vh'}}>
      <AdminSidebar />
      <main className="admin-content" style={{ padding: '20px', height: '100%', overflow: 'hidden' }}>
      
      <div className="billing-wrapper">
            
        {/* CATALOG */}
        <div className="billing-catalog">
          <div className="billing-search">
            <FaSearch style={{color:'#94a3b8'}}/>
            <input autoFocus placeholder="Scan / Search Product..." value={searchTerm} onChange={e=>setSearchTerm(e.target.value)}/>
          </div>
          <div className="catalog-grid">
            {filteredProducts.map(prod => (
              <div key={prod.id} className="pos-product-card" onClick={() => handleProductClick(prod)}>
                <img src={prod.image_url} className="pos-img" alt=""/>
                <div className="pos-meta">
                  <h4>{prod.name}</h4>
                  <div className="pos-price-stock">
                    <span style={{fontWeight:'bold'}}>₹{prod.variants ? prod.variants[0]?.price : prod.price}</span>
                    <span className={`stock-tag ${prod.stock_quantity < 5 ? 'low' : ''}`}>
                      Stk: {prod.stock_quantity}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* BILL / CART */}
        <div className="billing-cart">
          <div className="cart-header">
            <h3><FaCalculator /> New Bill</h3>
            <div style={{fontSize:'0.85rem', fontWeight:'normal'}}>{new Date().toLocaleDateString()}</div>
          </div>

          <div className="cart-body">
            {cart.length===0 ? <div style={{padding:'40px',textAlign:'center', color:'#cbd5e1'}}>Cart Empty</div> : 
              cart.map(item => (
                <div key={item.cartId} className="bill-item">
                  <div style={{minWidth:0}}>
                    <div className="b-name">{item.name}</div>
                    <div className="b-unit">
                      {item.unit} @ ₹{item.price}
                      {item.isManual && <span style={{fontSize:'0.7rem', color:'#666', marginLeft:'5px'}}>(Custom)</span>}
                    </div>
                  </div>
                  <div className="qty-group">
                    <div className="qty-btn" onClick={() => updateQty(item.cartId, -1)}><FaMinus size={8}/></div>
                    <div className="qty-val">{item.quantity}</div>
                    <div className="qty-btn" onClick={() => updateQty(item.cartId, 1)}><FaPlus size={8}/></div>
                  </div>
                  <div className="b-total">₹{item.price * item.quantity}</div>
                  <FaTimes style={{color:'#ef4444', cursor:'pointer'}} onClick={() => removeFromBill(item.cartId)}/>
                </div>
              ))
            }
          </div>

          {/* BILL FOOTER */}
          <div className="cart-footer">
            <div style={{display:'flex', gap:'10px', marginBottom:'15px'}}>
              <input className="form-input" style={{margin:0}} placeholder="Customer Name" value={customerName} onChange={e=>setCustomerName(e.target.value)} />
              <input className="form-input" style={{margin:0, width:'120px'}} placeholder="Phone" value={customerPhone} onChange={e=>setCustomerPhone(e.target.value)} />
            </div>

            <div className="modifiers-section">
              <div className="mod-row">
                <span className="mod-label">Discount (%)</span>
                <div className="disc-input-group">
                  <div className="disc-prefix">%</div>
                  <input type="number" value={discountVal} onChange={e=>setDiscountVal(Number(e.target.value))} />
                </div>
              </div>
              <div className="mod-row">
                <span className="mod-label">GST Tax</span>
                <div className="gst-pills">
                  {[0, 5, 12, 18].map(rate => (
                    <button key={rate} className={`gst-btn ${gstRate === rate ? 'active' : ''}`} onClick={() => setGstRate(rate)}>
                      {rate === 0 ? 'None' : `${rate}%`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pay-toggle">
                {['Cash', 'UPI', 'Card'].map(m => (
                  <div key={m} className={`pay-opt ${paymentMode === m ? 'active' : ''}`} onClick={()=>setPaymentMode(m)}>
                    {m}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="summary-line"><span>Subtotal</span><span>₹{subTotal}</span></div>
              {discountAmt > 0 && <div className="summary-line" style={{color:'#10b981'}}><span>Discount</span><span>- ₹{discountAmt}</span></div>}
              {taxAmt > 0 && <div className="summary-line"><span>Tax (GST {gstRate}%)</span><span>+ ₹{taxAmt}</span></div>}
              
              <div className="summary-line bold">
                <span>To Pay:</span><span>₹{grandTotal}</span>
              </div>
            </div>

            <div className="action-buttons">
              <button className="btn secondary" onClick={()=>setShowPreview(true)} disabled={cart.length===0} style={{justifyContent:'center'}}>
                <FaEye /> Preview
              </button>
              <button className="btn" onClick={processOrder} disabled={loading || cart.length===0} style={{justifyContent:'center'}}>
                {loading ? '...' : <><FaPrint/> PRINT</>}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* --- VARIANT MODAL WITH INTEGRATED MANUAL INPUT --- */}
      {/* --- VARIANT MODAL WITH INTEGRATED MANUAL INPUT --- */}
{showVariantModal && tempProduct && (
  <div className="billing-modal-overlay">
    <div className="billing-modal-content" style={{ maxWidth: '400px' }}>
      <div style={{display:'flex', justifyContent:'space-between', margin:'0 0 15px 0'}}>
        <h4 style={{margin:0}}>Select Variation</h4> 
        <FaTimes style={{cursor:'pointer'}} onClick={closeModal}/>
      </div>

      {/* Product Info */}
      <div className="modal-product-display" style={{textAlign:'center', marginBottom:'15px'}}>
        <img src={tempProduct.image_url} className="modal-product-img" alt={tempProduct.name} style={{width:'80px', height:'80px'}} />
        <div className="modal-product-title" style={{fontSize:'1rem', fontWeight:'bold', marginTop:'10px'}}>{tempProduct.name}</div>
      </div>

      {/* MANUAL INPUT SECTION - ALWAYS VISIBLE */}
      <div style={{ 
        background: '#f8fafc', 
        padding: '15px', 
        borderRadius: '8px', 
        marginBottom: '20px',
        border: '1px solid #e2e8f0'
      }}>
        <div style={{
          display: 'flex', 
          alignItems: 'center', 
          marginBottom: '15px',
          paddingBottom: '10px',
          borderBottom: '1px solid #e2e8f0'
        }}>
          <FaWeight style={{color: '#4f46e5', marginRight: '8px'}} />
          <span style={{fontSize: '0.9rem', fontWeight: '600', color: '#1e293b'}}>Custom Size & Price</span>
        </div>
        
        {/* Input Grid - Fixed Alignment */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '15px',
          marginBottom: '15px'
        }}>
          {/* Size Input */}
          <div>
            <label style={{
              display: 'block', 
              fontSize: '0.75rem', 
              color: '#64748b', 
              marginBottom: '6px',
              fontWeight: '500'
            }}>
              Size
            </label>
            <div style={{display: 'flex'}}>
              <input
                type="number"
                value={manualSize}
                onChange={(e) => setManualSize(e.target.value)}
                placeholder="Size"
                style={{
                  flex: 1,
                  padding: '10px',
                  border: '1px solid #cbd5e1',
                  borderRight: 'none',
                  borderRadius: '6px 0 0 6px',
                  fontSize: '14px',
                  outline: 'none',
                  minWidth: '0',
                  background: 'white'
                }}
              />
              <select 
                value={manualUnit}
                onChange={(e) => setManualUnit(e.target.value)}
                style={{
                  padding: '0 10px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '0 6px 6px 0',
                  background: 'white',
                  fontSize: '14px',
                  minWidth: '60px',
                  cursor: 'pointer',
                  outline: 'none'
                }}
              >
                <option value="g">g</option>
                <option value="kg">kg</option>
              </select>
            </div>
          </div>
          
          {/* Price Input */}
          <div>
            <label style={{
              display: 'block', 
              fontSize: '0.75rem', 
              color: '#64748b', 
              marginBottom: '6px',
              fontWeight: '500'
            }}>
              Price (₹)
            </label>
            <div style={{display: 'flex', alignItems: 'center'}}>
              <FaRupeeSign style={{
                position: 'absolute',
                marginLeft: '10px',
                color: '#64748b',
                fontSize: '14px'
              }} />
              <input
                type="number"
                value={manualPrice}
                onChange={(e) => setManualPrice(e.target.value)}
                placeholder="Price"
                style={{
                  width: '100%',
                  padding: '10px 10px 10px 32px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  fontSize: '14px',
                  outline: 'none',
                  boxSizing: 'border-box',
                  background: 'white'
                }}
              />
            </div>
          </div>
        </div>
        
        {/* Add Button for Manual Item */}
        <button 
          onClick={handleAddManualItem}
          disabled={!manualSize || !manualPrice || isNaN(manualSize) || isNaN(manualPrice)}
          style={{
            width: '100%',
            background: !manualSize || !manualPrice ? '#e2e8f0' : '#4f46e5',
            color: !manualSize || !manualPrice ? '#94a3b8' : 'white',
            border: 'none',
            borderRadius: '8px',
            padding: '12px',
            fontSize: '0.9rem',
            fontWeight: 'bold',
            cursor: (!manualSize || !manualPrice) ? 'not-allowed' : 'pointer',
            transition: 'all 0.2s'
          }}
          onMouseOver={(e) => {
            if (!(!manualSize || !manualPrice)) {
              e.target.style.background = '#4338ca';
            }
          }}
          onMouseOut={(e) => {
            if (!(!manualSize || !manualPrice)) {
              e.target.style.background = '#4f46e5';
            }
          }}
        >
          Add Custom Item
        </button>

        {/* Rate per kg calculation */}
        {manualSize && manualPrice && (
          <div style={{
            background: '#f0f9ff',
            padding: '10px',
            borderRadius: '6px',
            marginTop: '12px',
            fontSize: '0.8rem',
            border: '1px solid #e0f2fe',
            textAlign: 'center'
          }}>
            <div style={{display: 'inline-flex', alignItems: 'center', gap: '8px'}}>
              <span style={{color: '#475569'}}>Rate per kg:</span>
              <strong style={{color: '#1e293b', fontSize: '0.9rem'}}>
                ₹{(manualUnit === 'kg' 
                  ? (parseFloat(manualPrice) / parseFloat(manualSize)).toFixed(2)
                  : ((parseFloat(manualPrice) / parseFloat(manualSize)) * 1000).toFixed(2)
                )}
              </strong>
            </div>
          </div>
        )}
      </div>

      {/* STANDARD VARIANTS */}
      <div style={{marginBottom: '10px'}}>
        <div style={{
          fontSize: '0.8rem', 
          color: '#64748b', 
          marginBottom: '12px', 
          fontWeight: '600',
          paddingBottom: '8px',
          borderBottom: '1px solid #e2e8f0'
        }}>
          Standard Sizes
        </div>
        <div className="variant-grid">
          {tempProduct.variants.map((v, i) => {
            const effPrice = Math.round(v.price - (v.price*(v.discount||0)/100));
            const stockNum = Number(v.stock);
            
            return (
              <button 
                key={i} 
                className="variant-btn"
                disabled={stockNum < 1}
                onClick={() => handleSelectVariant(v)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  background: stockNum < 1 ? '#fef2f2' : '#f8fafc',
                  cursor: stockNum < 1 ? 'not-allowed' : 'pointer',
                  transition: 'all 0.2s',
                  minHeight: '80px'
                }}
                onMouseOver={(e) => {
                  if (stockNum >= 1) {
                    e.target.style.background = '#e0e7ff';
                    e.target.style.borderColor = '#4f46e5';
                    e.target.style.transform = 'translateY(-2px)';
                  }
                }}
                onMouseOut={(e) => {
                  if (stockNum >= 1) {
                    e.target.style.background = '#f8fafc';
                    e.target.style.borderColor = '#e2e8f0';
                    e.target.style.transform = 'translateY(0)';
                  }
                }}
              >
                <div style={{fontSize: '1rem', fontWeight: 'bold', color: stockNum < 1 ? '#94a3b8' : '#1e293b'}}>
                  {v.unit}
                </div>
                <div style={{
                  fontSize: '1.1rem', 
                  fontWeight: 'bold', 
                  color: stockNum < 1 ? '#94a3b8' : '#4f46e5', 
                  margin: '5px 0'
                }}>
                  ₹{effPrice}
                </div>
                
                <div style={{
                  fontSize: '0.7rem',
                  marginTop: '3px',
                  color: stockNum >= 1 ? '#16a34a' : '#ef4444',
                  fontWeight: '600'
                }}>
                  {stockNum >= 1 ? 'In Stock' : `Out of Stock`}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  </div>
)}

      {/* --- PREVIEW MODAL --- */}
      {showPreview && (
        <div className="preview-modal-overlay">
          <div className="preview-content">
            <div className="preview-body">
              <div className="rec-header">
                <h3>BILL PREVIEW</h3>
                <p>{new Date().toLocaleString()}</p>
              </div>
              <div>Customer: {customerName || 'N/A'}</div>
              <table className="rec-table">
                <tbody>
                  {cart.map((item, i) => (
                    <tr key={i}>
                      <td>{item.name} <br/><small>{item.unit} {item.isManual && '(Custom)'}</small></td>
                      <td style={{textAlign:'right'}}>{item.quantity} x {item.price} = {item.price * item.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="rec-total">
                <div>Subtotal: ₹{subTotal}</div>
                <div>Disc: -₹{discountAmt}</div>
                <div>Tax: +₹{taxAmt}</div>
                <div style={{fontSize:'18px', marginTop:'5px'}}>Total: ₹{grandTotal}</div>
              </div>
            </div>
            <div className="preview-footer">
              <button className="btn secondary" style={{color:'#fff'}} onClick={()=>setShowPreview(false)}>Edit</button>
              <button className="btn" style={{background:'#10b981'}} onClick={processOrder}>Confirm</button>
            </div>
          </div>
        </div>
      )}

      </main>
    </div>
  );
};

export default Billing;