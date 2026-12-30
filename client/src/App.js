import React, { useState, useEffect, useRef } from 'react';
import { parseCardString, generateSearchLinks } from './utils/parser';
import './App.css';

function csvSafe(v) {
  if (v == null) return '';
  const s = String(v).replace(/"/g, '""');
  return `"${s}"`;
}

function formatPrice(value) {
  if (!value) return '';
  const num = parseFloat(String(value).replace(/[^\d.]/g, ''));
  if (isNaN(num)) return '';
  return '$' + num.toFixed(2);
}

function parsePrice(value) {
  if (!value) return 0;
  const num = parseFloat(String(value).replace(/[^\d.]/g, ''));
  return isNaN(num) ? 0 : num;
}

function calculateTotal(rows, priceType) {
  return rows.reduce((sum, row) => {
    const price = priceType === 'ebay' ? row.ebayPrice : row.ratingPrice;
    return sum + parsePrice(price);
  }, 0);
}

function calculateTotalExcludingActive(rows, priceType) {
  return rows.reduce((sum, row) => {
    if (row.listingStatus?.active) return sum;
    const price = priceType === 'ebay' ? row.ebayPrice : row.ratingPrice;
    return sum + parsePrice(price);
  }, 0);
}

function calculateActiveListing(rows, priceType) {
  return rows.reduce((sum, row) => {
    if (!row.listingStatus?.active) return sum;
    const price = priceType === 'ebay' ? row.ebayPrice : row.ratingPrice;
    return sum + parsePrice(price);
  }, 0);
}

function calculateNotListed(rows, priceType) {
  return rows.reduce((sum, row) => {
    if (!row.listingStatus?.notListed) return sum;
    const price = priceType === 'ebay' ? row.ebayPrice : row.ratingPrice;
    return sum + parsePrice(price);
  }, 0);
}

function countNotListed(rows) {
  return rows.filter(row => row.listingStatus?.notListed).length;
}

export default function App() {
  const [tableMode, setTableMode] = useState(() => {
    try {
      const raw = localStorage.getItem('cardTableMode');
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  });
  const [input, setInput] = useState('');
  const [rows, setRows] = useState(() => {
    try {
      const raw = localStorage.getItem('cardRows');
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  });
  const [currentDatasetName, setCurrentDatasetName] = useState('');
  const [savedDatasets, setSavedDatasets] = useState(() => {
    try {
      const raw = localStorage.getItem('cardDatasets');
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  });
  const [loading, setLoading] = useState(false);
  const [editingIndex, setEditingIndex] = useState(null);
  const [editingValue, setEditingValue] = useState('');
  const [editingPrice, setEditingPrice] = useState(null); // {index, type} where type is 'ebay' or 'rating'
  const [priceInput, setPriceInput] = useState('');
  const [editingLink, setEditingLink] = useState(null); // {index} for rating link
  const [linkInput, setLinkInput] = useState('');
  const [editingComment, setEditingComment] = useState(null); // {index} for comments
  const [commentInput, setCommentInput] = useState('');
  const [showDatasetManager, setShowDatasetManager] = useState(false);
  const [newDatasetName, setNewDatasetName] = useState('');
  const tableContainerRef = useRef(null);

  useEffect(() => {
    if (tableContainerRef.current) {
      tableContainerRef.current.scrollTop = tableContainerRef.current.scrollHeight;
    }
  }, [rows]);

  useEffect(() => {
    try {
      localStorage.setItem('cardRows', JSON.stringify(rows));
    } catch (e) {
      console.error('Failed to save rows to localStorage:', e);
    }
  }, [rows]);

  useEffect(() => {
    try {
      if (tableMode) {
        localStorage.setItem('cardTableMode', JSON.stringify(tableMode));
      } else {
        localStorage.removeItem('cardTableMode');
      }
    } catch (e) {
      console.error('Failed to save tableMode to localStorage:', e);
    }
  }, [tableMode]);

  function clearAll() {
    if (typeof window !== 'undefined' && !window.confirm('Clear all entries? This cannot be undone.')) return;
    setRows([]);
    try { localStorage.removeItem('cardRows'); } catch (e) {}
  }

  function confirmReset() {
    if (typeof window !== 'undefined' && !window.confirm('Reset to table selection screen?')) return;
    // clear the stored rows and localStorage, then go back to the chooser
    setRows([]);
    try { localStorage.removeItem('cardRows'); } catch (e) {}
    setTableMode(null);
  }

  function saveDataset() {
    const name = newDatasetName.trim();
    if (!name) {
      alert('Please enter a dataset name');
      return;
    }
    if (rows.length === 0) {
      alert('No data to save');
      return;
    }
    
    const updated = { ...savedDatasets, [name]: { rows, tableMode } };
    setSavedDatasets(updated);
    try { localStorage.setItem('cardDatasets', JSON.stringify(updated)); } catch (e) {}
    setCurrentDatasetName(name);
    setNewDatasetName('');
    alert(`Dataset "${name}" saved!`);
  }

  function loadDataset(name) {
    const dataset = savedDatasets[name];
    if (dataset) {
      setRows(dataset.rows);
      setTableMode(dataset.tableMode);
      setCurrentDatasetName(name);
      setShowDatasetManager(false);
    }
  }

  function deleteDataset(name) {
    if (!window.confirm(`Delete dataset "${name}"?`)) return;
    const updated = { ...savedDatasets };
    delete updated[name];
    setSavedDatasets(updated);
    try { localStorage.setItem('cardDatasets', JSON.stringify(updated)); } catch (e) {}
    if (currentDatasetName === name) {
      setCurrentDatasetName('');
      setRows([]);
    }
  }

  async function handleLookup() {
    if (!input.trim()) return;
    const query = input.trim();

    const parsed = parseCardString(query);
    const urls = generateSearchLinks(parsed);

    const baseRow = {
      card: query,
      ebayPrice: '',
      listingStatus: { active: false, notListed: false },
      urls,
      ratingPrice: '',
      ratingLink: '',
      comments: ''
    };

    setRows(prev => [...prev, baseRow]);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('http://localhost:4000/api/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query })
      });
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (data) {
        const updated = {
          card: query,
          ebayPrice: '',
          listingStatus: { active: false, notListed: false },
          urls: data.urls || urls,
          ratingPrice: '',
          ratingLink: '',
          comments: ''
        };
        setRows(prev => [...prev.slice(0, -1), updated]);
        // Auto-open eBay link in both modes
        if (updated.urls?.ebayLink) {
          window.open(updated.urls.ebayLink, '_blank');
        }
        setLoading(false);
        return;
      }
    } catch (e) {
      // ignore
    }

    // Auto-open eBay link in both modes (for initial URLs if no API data)
    if (urls?.ebayLink) {
      window.open(urls.ebayLink, '_blank');
    }

    setLoading(false);
  }


  function exportCSV() {
    if (tableMode === 'new') {
      const headers = [
        'Year Brand playerName [description] cardNumber — Agency Rating',
        'eBay price',
        'Listing Status',
        'eBay link',
        'Rating price',
        'Rating link',
        'Comments'
      ];
      const lines = [headers.join(',')].concat(rows.map(r => {
        const ebayLink = (r.urls && r.urls.ebayLink) ? r.urls.ebayLink : '';
        const listingStatus = r.listingStatus?.active ? 'Active listing' : (r.listingStatus?.notListed ? 'Not listed' : 'Sold');
        return [csvSafe(r.card), csvSafe(r.ebayPrice || ''), csvSafe(listingStatus), csvSafe(ebayLink), csvSafe(r.ratingPrice || ''), csvSafe(r.ratingLink || ''), csvSafe(r.comments || '')].join(',');
      }));
      
      // Add total rows
      if (rows.length > 0) {
        lines.push(['TOTAL (Sold)', csvSafe(formatPrice(calculateTotalExcludingActive(rows, 'ebay'))), '', '', csvSafe(formatPrice(calculateTotalExcludingActive(rows, 'rating'))), '', ''].join(','));
        if (rows.some(r => r.listingStatus?.active)) {
          lines.push(['TOTAL (Active Listings)', csvSafe(formatPrice(calculateActiveListing(rows, 'ebay'))), '', '', csvSafe(formatPrice(calculateActiveListing(rows, 'rating'))), '', ''].join(','));
        }
        if (rows.some(r => r.listingStatus?.notListed)) {
          lines.push(['TOTAL (Not Listed)', csvSafe(formatPrice(calculateNotListed(rows, 'ebay'))), '', '', csvSafe(formatPrice(calculateNotListed(rows, 'rating'))), '', ''].join(','));
          lines.push(['COUNT (Not Listed)', countNotListed(rows), '', '', '', '', ''].join(','));
        }
      }
      
      const csv = lines.join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'card-prices.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } else {
      const headers = ['Card', 'eBay Sold Price', 'Listing Status', 'Search Links', 'Comments'];
      const lines = [headers.join(',')].concat(rows.map(r => {
        const link = (r.urls && r.urls.ebayLink) ? r.urls.ebayLink : '';
        const listingStatus = r.listingStatus?.active ? 'Active listing' : (r.listingStatus?.notListed ? 'Not listed' : 'Sold');
        return [csvSafe(r.card), csvSafe(r.ebayPrice || ''), csvSafe(listingStatus), csvSafe(link), csvSafe(r.comments || '')].join(',');
      }));
      
      // Add total rows
      if (rows.length > 0) {
        lines.push(['TOTAL (Sold)', csvSafe(formatPrice(calculateTotalExcludingActive(rows, 'ebay'))), '', csvSafe('')].join(','));
        if (rows.some(r => r.listingStatus?.active)) {
          lines.push(['TOTAL (Active Listings)', csvSafe(formatPrice(calculateActiveListing(rows, 'ebay'))), '', csvSafe('')].join(','));
        }
        if (rows.some(r => r.listingStatus?.notListed)) {
          lines.push(['TOTAL (Not Listed)', csvSafe(formatPrice(calculateNotListed(rows, 'ebay'))), '', csvSafe('')].join(','));
          lines.push(['COUNT (Not Listed)', countNotListed(rows), '', csvSafe('')].join(','));
        }
      }
      
      const csv = lines.join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'card-prices.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }
  }

  useEffect(() => { 
    try { 
      localStorage.setItem('cardRows', JSON.stringify(rows));
      localStorage.setItem('cardDatasets', JSON.stringify(savedDatasets));
    } catch (e) {} 
  }, [rows, savedDatasets]);

  return (
    <div className="app-container" style={{ fontFamily: 'sans-serif' }}>
      {tableMode == null ? (
        <div style={{ textAlign: 'center', paddingTop: 40 }}>
          <h2>Choose table format</h2>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginTop: 16, flexWrap: 'wrap' }}>
            <button onClick={() => { setTableMode('new'); setRows([]); setCurrentDatasetName(''); }}>Table with eBay and ratings agency columns</button>
            <button onClick={() => { setTableMode('old'); setRows([]); setCurrentDatasetName(''); }}>Table with eBay columns only</button>
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', marginBottom: 16, gap: 8 }}>
            <div>
              <h2 style={{ margin: '0 0 8px 0' }}>Card Look-Up</h2>
              <p style={{ margin: 0, fontSize: '14px', color: '#666' }}>
                To search card, enter: "{tableMode === 'new' ? 'Year Brand cardName cardNumber Agency Rating' : 'cardName Brand cardNumber'}"
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button className="reset-button" onClick={confirmReset}>Reset</button>
              <button className="clear-button" onClick={clearAll}>Clear list</button>
              <button className="dataset-button" onClick={() => setShowDatasetManager(true)}>Save/Load Datasets</button>
              {currentDatasetName && <span style={{ padding: '8px 12px', fontWeight: 'bold', color: '#2196F3', background: '#f0f8ff', borderRadius: '4px', whiteSpace: 'nowrap' }}>Dataset: {currentDatasetName}</span>}
            </div>
          </div>

          <div className="input-row" style={{ marginBottom: 8 }}>
            <div style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', overflow: 'hidden' }} aria-hidden="true">
              <input type="text" name="cc-number" autoComplete="cc-number" tabIndex={-1} />
              <input type="text" name="cc-exp" autoComplete="cc-exp" tabIndex={-1} />
              <input type="text" name="cc-csc" autoComplete="cc-csc" tabIndex={-1} />
            </div>

            <input
              name="card_query"
              style={{ width: '70%' }}
              type="search"
              value={input}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              autoCapitalize="off"
              inputMode="text"
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !loading) handleLookup(); }}
              placeholder={'e.g. 1998 Topps Ken Griffey Jr. #34 — PSA 6'}
            />
            <button onClick={handleLookup} disabled={loading} style={{ marginLeft: 8 }}>Lookup</button>
          </div>

          <div className="table-wrapper" ref={tableContainerRef}>
            <table border="1" cellPadding="6" style={{ borderCollapse: 'collapse', width: '100%' }}>
              <thead>
                {tableMode === 'new' ? (
                  <tr>
                    <th>Card</th>
                    <th>eBay price</th>
                    <th>Listing Status</th>
                    <th>eBay link</th>
                    <th>Rating price</th>
                    <th>Rating link</th>
                    <th>Comments</th>
                    <th>Actions</th>
                  </tr>
                ) : (
                  <tr>
                    <th>Card</th>
                    <th>eBay Sold Price</th>
                    <th>Listing Status</th>
                    <th>Search Links</th>
                    <th>Comments</th>
                    <th>Actions</th>
                  </tr>
                )}
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td
                      onClick={() => { setEditingIndex(i); setEditingValue(r.card || ''); }}
                      style={{ cursor: 'pointer', backgroundColor: editingIndex === i ? '#e8f5e9' : 'transparent' }}
                    >
                      {editingIndex === i ? (
                        <input 
                          autoFocus
                          value={editingValue} 
                          onChange={e => setEditingValue(e.target.value)} 
                          onBlur={() => {
                            const newCard = editingValue.trim();
                            if (newCard && newCard !== r.card) {
                              const parsed = parseCardString(newCard);
                              const urls = generateSearchLinks(parsed);
                              setRows(prev => prev.map((row, idx) => idx === i ? {...row, card: newCard, urls} : row));
                            }
                            setEditingIndex(null);
                            setEditingValue('');
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              const newCard = editingValue.trim();
                              if (newCard && newCard !== r.card) {
                                const parsed = parseCardString(newCard);
                                const urls = generateSearchLinks(parsed);
                                setRows(prev => prev.map((row, idx) => idx === i ? {...row, card: newCard, urls} : row));
                              }
                              setEditingIndex(null);
                              setEditingValue('');
                            } else if (e.key === 'Escape') {
                              setEditingIndex(null);
                              setEditingValue('');
                            }
                          }}
                          style={{ width: '100%', padding: '4px' }}
                        />
                      ) : (
                        r.card
                      )}
                    </td>
                    {tableMode === 'new' ? (
                      <>
                        <td 
                          onClick={() => { if (!r.listingStatus?.notListed) { setEditingPrice({index: i, type: 'ebay'}); setPriceInput(r.ebayPrice || ''); } }}
                          style={{ cursor: r.listingStatus?.notListed ? 'not-allowed' : 'pointer', backgroundColor: r.listingStatus?.notListed ? '#f5f5f5' : (editingPrice?.index === i && editingPrice?.type === 'ebay' ? '#e8f5e9' : 'transparent'), opacity: r.listingStatus?.notListed ? 0.6 : 1 }}
                        >
                          {editingPrice?.index === i && editingPrice?.type === 'ebay' ? (
                            <input 
                              autoFocus
                              type="text" 
                              value={priceInput} 
                              onChange={e => setPriceInput(e.target.value)}
                              onBlur={() => {
                                const formatted = formatPrice(priceInput);
                                setRows(prev => prev.map((row, idx) => idx === i ? {...row, ebayPrice: formatted} : row));
                                setEditingPrice(null);
                                setPriceInput('');
                              }}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  const formatted = formatPrice(priceInput);
                                  setRows(prev => prev.map((row, idx) => idx === i ? {...row, ebayPrice: formatted} : row));
                                  setEditingPrice(null);
                                  setPriceInput('');
                                } else if (e.key === 'Escape') {
                                  setEditingPrice(null);
                                  setPriceInput('');
                                }
                              }}
                              style={{ width: '100%', padding: '4px' }}
                              placeholder="Enter price"
                            />
                          ) : (
                            r.ebayPrice || ''
                          )}
                        </td>
                        <td style={{ textAlign: 'center', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', margin: 0 }}>
                              <input 
                                type="checkbox"
                                checked={r.listingStatus?.active || false}
                                onChange={e => setRows(prev => prev.map((row, idx) => idx === i ? {...row, listingStatus: {...row.listingStatus, active: e.target.checked}} : row))}
                              />
                              Active listing
                            </label>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', margin: 0 }}>
                              <input 
                                type="checkbox"
                                checked={r.listingStatus?.notListed || false}
                                onChange={e => setRows(prev => prev.map((row, idx) => idx === i ? {...row, listingStatus: {...row.listingStatus, notListed: e.target.checked}} : row))}
                              />
                              Not listed
                            </label>
                          </div>
                        </td>
                        <td>{(r.urls && r.urls.ebayLink) ? (<a href={r.urls.ebayLink} target="_blank" rel="noreferrer">eBay link</a>) : ''}</td>
                        <td 
                          onClick={() => { setEditingPrice({index: i, type: 'rating'}); setPriceInput(r.ratingPrice || ''); }}
                          style={{ cursor: 'pointer', backgroundColor: editingPrice?.index === i && editingPrice?.type === 'rating' ? '#e8f5e9' : 'transparent' }}
                        >
                          {editingPrice?.index === i && editingPrice?.type === 'rating' ? (
                            <input 
                              autoFocus
                              type="text" 
                              value={priceInput} 
                              onChange={e => setPriceInput(e.target.value)}
                              onBlur={() => {
                                const formatted = formatPrice(priceInput);
                                setRows(prev => prev.map((row, idx) => idx === i ? {...row, ratingPrice: formatted} : row));
                                setEditingPrice(null);
                                setPriceInput('');
                              }}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  const formatted = formatPrice(priceInput);
                                  setRows(prev => prev.map((row, idx) => idx === i ? {...row, ratingPrice: formatted} : row));
                                  setEditingPrice(null);
                                  setPriceInput('');
                                } else if (e.key === 'Escape') {
                                  setEditingPrice(null);
                                  setPriceInput('');
                                }
                              }}
                              style={{ width: '100%', padding: '4px' }}
                              placeholder="Enter price"
                            />
                          ) : (
                            r.ratingPrice || ''
                          )}
                        </td>
                        <td 
                          onClick={() => { setEditingLink({index: i}); setLinkInput(r.ratingLink || ''); }}
                          style={{ cursor: 'pointer', backgroundColor: editingLink?.index === i ? '#e8f5e9' : 'transparent' }}
                        >
                          {editingLink?.index === i ? (
                            <input 
                              autoFocus
                              type="text" 
                              value={linkInput} 
                              onChange={e => setLinkInput(e.target.value)}
                              onBlur={() => {
                                setRows(prev => prev.map((row, idx) => idx === i ? {...row, ratingLink: linkInput} : row));
                                setEditingLink(null);
                                setLinkInput('');
                              }}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  setRows(prev => prev.map((row, idx) => idx === i ? {...row, ratingLink: linkInput} : row));
                                  setEditingLink(null);
                                  setLinkInput('');
                                } else if (e.key === 'Escape') {
                                  setEditingLink(null);
                                  setLinkInput('');
                                }
                              }}
                              style={{ width: '100%', padding: '4px' }}
                              placeholder="Paste rating site link"
                            />
                          ) : (
                            r.ratingLink ? (<a href={r.ratingLink} target="_blank" rel="noreferrer">Rating site</a>) : ''
                          )}
                        </td>
                        <td 
                          onClick={() => { setEditingComment({index: i}); setCommentInput(r.comments || ''); }}
                          style={{ cursor: 'pointer', backgroundColor: editingComment?.index === i ? '#e8f5e9' : 'transparent' }}
                        >
                          {editingComment?.index === i ? (
                            <input 
                              autoFocus
                              type="text" 
                              value={commentInput} 
                              onChange={e => setCommentInput(e.target.value)}
                              onBlur={() => {
                                setRows(prev => prev.map((row, idx) => idx === i ? {...row, comments: commentInput} : row));
                                setEditingComment(null);
                                setCommentInput('');
                              }}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  setRows(prev => prev.map((row, idx) => idx === i ? {...row, comments: commentInput} : row));
                                  setEditingComment(null);
                                  setCommentInput('');
                                } else if (e.key === 'Escape') {
                                  setEditingComment(null);
                                  setCommentInput('');
                                }
                              }}
                              style={{ width: '100%', padding: '4px' }}
                              placeholder="Add comments"
                            />
                          ) : (
                            r.comments || ''
                          )}
                        </td>
                      </>
                    ) : (
                      <>
                        <td 
                          onClick={() => { if (!r.listingStatus?.notListed) { setEditingPrice({index: i, type: 'ebay'}); setPriceInput(r.ebayPrice || ''); } }}
                          style={{ cursor: r.listingStatus?.notListed ? 'not-allowed' : 'pointer', backgroundColor: r.listingStatus?.notListed ? '#f5f5f5' : (editingPrice?.index === i && editingPrice?.type === 'ebay' ? '#e8f5e9' : 'transparent'), opacity: r.listingStatus?.notListed ? 0.6 : 1 }}
                        >
                          {editingPrice?.index === i && editingPrice?.type === 'ebay' ? (
                            <input 
                              autoFocus
                              type="text" 
                              value={priceInput} 
                              onChange={e => setPriceInput(e.target.value)}
                              onBlur={() => {
                                const formatted = formatPrice(priceInput);
                                setRows(prev => prev.map((row, idx) => idx === i ? {...row, ebayPrice: formatted} : row));
                                setEditingPrice(null);
                                setPriceInput('');
                              }}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  const formatted = formatPrice(priceInput);
                                  setRows(prev => prev.map((row, idx) => idx === i ? {...row, ebayPrice: formatted} : row));
                                  setEditingPrice(null);
                                  setPriceInput('');
                                } else if (e.key === 'Escape') {
                                  setEditingPrice(null);
                                  setPriceInput('');
                                }
                              }}
                              style={{ width: '100%', padding: '4px' }}
                              placeholder="Enter price"
                            />
                          ) : (
                            r.ebayPrice || ''
                          )}
                        </td>
                        <td style={{ textAlign: 'center', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', margin: 0 }}>
                              <input 
                                type="checkbox"
                                checked={r.listingStatus?.active || false}
                                onChange={e => setRows(prev => prev.map((row, idx) => idx === i ? {...row, listingStatus: {...row.listingStatus, active: e.target.checked}} : row))}
                              />
                              Active listing
                            </label>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', margin: 0 }}>
                              <input 
                                type="checkbox"
                                checked={r.listingStatus?.notListed || false}
                                onChange={e => setRows(prev => prev.map((row, idx) => idx === i ? {...row, listingStatus: {...row.listingStatus, notListed: e.target.checked}} : row))}
                              />
                              Not listed
                            </label>
                          </div>
                        </td>
                        <td>{(r.urls && r.urls.ebayLink) ? (<a href={r.urls.ebayLink} target="_blank" rel="noreferrer">eBay link</a>) : ''}</td>
                        <td 
                          onClick={() => { setEditingComment({index: i}); setCommentInput(r.comments || ''); }}
                          style={{ cursor: 'pointer', backgroundColor: editingComment?.index === i ? '#e8f5e9' : 'transparent' }}
                        >
                          {editingComment?.index === i ? (
                            <input 
                              autoFocus
                              type="text" 
                              value={commentInput} 
                              onChange={e => setCommentInput(e.target.value)}
                              onBlur={() => {
                                setRows(prev => prev.map((row, idx) => idx === i ? {...row, comments: commentInput} : row));
                                setEditingComment(null);
                                setCommentInput('');
                              }}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  setRows(prev => prev.map((row, idx) => idx === i ? {...row, comments: commentInput} : row));
                                  setEditingComment(null);
                                  setCommentInput('');
                                } else if (e.key === 'Escape') {
                                  setEditingComment(null);
                                  setCommentInput('');
                                }
                              }}
                              style={{ width: '100%', padding: '4px' }}
                              placeholder="Add comments"
                            />
                          ) : (
                            r.comments || ''
                          )}
                        </td>
                      </>
                    )}
                    <td className="actions-cell">
                      {editingIndex === i ? (
                        <>
                          <button onClick={() => { setEditingIndex(null); setEditingValue(''); }}>Cancel</button>
                        </>
                      ) : (
                        <>
                          <button onClick={() => { setRows(prev => [...prev.slice(0, i + 1), {...r}, ...prev.slice(i + 1)]); }}>Duplicate</button>
                          <button onClick={() => { setRows(prev => prev.filter((_, idx) => idx !== i)); }} style={{ marginLeft: 6 }}>Delete</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {rows.length > 0 && (
                  <>
                    <tr style={{ fontWeight: 'bold', backgroundColor: '#f5f5f5' }}>
                      <td>TOTAL (Sold)</td>
                      {tableMode === 'new' ? (
                        <>
                          <td>{formatPrice(calculateTotalExcludingActive(rows, 'ebay'))}</td>
                          <td></td>
                          <td>{formatPrice(calculateTotalExcludingActive(rows, 'rating'))}</td>
                          <td></td>
                          <td></td>
                          <td></td>
                        </>
                      ) : (
                        <>
                          <td>{formatPrice(calculateTotalExcludingActive(rows, 'ebay'))}</td>
                          <td></td>
                          <td></td>
                          <td></td>
                        </>
                      )}
                      <td></td>
                    </tr>
                    {rows.some(r => r.listingStatus?.active) && (
                      <tr style={{ fontWeight: 'bold', backgroundColor: '#fff3cd' }}>
                        <td>TOTAL (Active Listings)</td>
                        {tableMode === 'new' ? (
                          <>
                            <td>{formatPrice(calculateActiveListing(rows, 'ebay'))}</td>
                            <td></td>
                            <td>{formatPrice(calculateActiveListing(rows, 'rating'))}</td>
                            <td></td>
                            <td></td>
                            <td></td>
                          </>
                        ) : (
                          <>
                            <td>{formatPrice(calculateActiveListing(rows, 'ebay'))}</td>
                            <td></td>
                            <td></td>
                            <td></td>
                          </>
                        )}
                        <td></td>
                      </tr>
                    )}
                    {rows.some(r => r.listingStatus?.notListed) && (
                      <tr style={{ fontWeight: 'bold', backgroundColor: '#f8d7da' }}>
                        <td>TOTAL (Not Listed)</td>
                        {tableMode === 'new' ? (
                          <>
                            <td>{formatPrice(calculateNotListed(rows, 'ebay'))}</td>
                            <td></td>
                            <td>{formatPrice(calculateNotListed(rows, 'rating'))}</td>
                            <td></td>
                            <td></td>
                            <td></td>
                          </>
                        ) : (
                          <>
                            <td>{formatPrice(calculateNotListed(rows, 'ebay'))}</td>
                            <td></td>
                            <td></td>
                            <td></td>
                          </>
                        )}
                        <td></td>
                      </tr>
                    )}
                    {rows.some(r => r.listingStatus?.notListed) && (
                      <tr style={{ fontWeight: 'bold', backgroundColor: '#e9ecef' }}>
                        <td>COUNT (Not Listed)</td>
                        {tableMode === 'new' ? (
                          <>
                            <td>{countNotListed(rows)}</td>
                            <td></td>
                            <td></td>
                            <td></td>
                            <td></td>
                            <td></td>
                          </>
                        ) : (
                          <>
                            <td>{countNotListed(rows)}</td>
                            <td></td>
                            <td></td>
                            <td></td>
                          </>
                        )}
                        <td></td>
                      </tr>
                    )}
                  </>
                )}
              </tbody>
            </table>
          </div>

          <div style={{ marginTop: 12 }}>
            <button onClick={exportCSV} disabled={rows.length === 0}>Export CSV</button>
          </div>

          {showDatasetManager && (
            <div style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: 'rgba(0,0,0,0.5)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1001
            }}>
              <div style={{
                backgroundColor: 'white',
                padding: '20px',
                borderRadius: '8px',
                maxWidth: '500px',
                maxHeight: '80vh',
                overflow: 'auto',
                boxShadow: '0 4px 6px rgba(0,0,0,0.1)'
              }}>
                <h3 style={{ marginTop: 0 }}>Save/Load Datasets</h3>
                
                <div style={{ marginBottom: '20px', paddingBottom: '20px', borderBottom: '1px solid #ddd' }}>
                  <h4>Save Current Dataset</h4>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input 
                      type="text" 
                      placeholder="Dataset name" 
                      value={newDatasetName}
                      onChange={e => setNewDatasetName(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && saveDataset()}
                      style={{ flex: 1, padding: '8px', border: '1px solid #ccc', borderRadius: '4px' }}
                    />
                    <button 
                      onClick={saveDataset}
                      style={{ padding: '8px 16px', backgroundColor: '#4CAF50', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                    >
                      Save
                    </button>
                  </div>
                </div>

                <div>
                  <h4>Saved Datasets ({Object.keys(savedDatasets).length})</h4>
                  {Object.keys(savedDatasets).length === 0 ? (
                    <p style={{ color: '#999' }}>No saved datasets yet</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {Object.keys(savedDatasets).map(name => (
                        <div 
                          key={name}
                          style={{ 
                            padding: '12px', 
                            border: '1px solid #ddd', 
                            borderRadius: '4px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            backgroundColor: currentDatasetName === name ? '#e8f5e9' : 'transparent'
                          }}
                        >
                          <div>
                            <strong>{name}</strong>
                            <div style={{ fontSize: '12px', color: '#666' }}>{savedDatasets[name].rows.length} items</div>
                          </div>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <button 
                              onClick={() => loadDataset(name)}
                              style={{ padding: '6px 12px', backgroundColor: '#2196F3', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                            >
                              Load
                            </button>
                            <button 
                              onClick={() => deleteDataset(name)}
                              style={{ padding: '6px 12px', backgroundColor: '#f44336', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ marginTop: '20px', textAlign: 'right' }}>
                  <button 
                    onClick={() => setShowDatasetManager(false)}
                    style={{ padding: '8px 16px', backgroundColor: '#999', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
