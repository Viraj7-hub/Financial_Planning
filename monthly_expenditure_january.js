document.addEventListener('DOMContentLoaded', function() {
    const totalExpense = document.getElementById('total_expense');
    const modalTitle = document.getElementById('modal-title');
    const modal = document.getElementById('expenseModal');
    const monthlyTotal = document.getElementById('monthly_total'); // Add this
    const expenseTableBody = document.getElementById('expenseTableBody');
    const expenseForm = document.getElementById('expenseForm');
    const closeModalButton = document.querySelector('.close-btn');
    const cells = document.querySelectorAll('#month-calendar td:not(.empty)');

    let expensesByDate = {};
    let categoryExpenseByDate = {}; // NEW OBJECT

    // Add these: Monthly category aggregates and chart instance
    let monthlyCategoryExpenses = { Housing: 0, Groceries: 0, Transportation: 0, Shopping: 0, Other: 0 };
    let monthlyChartInstance = null;
    // Load initial expenses and monthly total
function renderMonthlyChart() {
    const ctx = document.getElementById('monthlyCategoryChart').getContext('2d');
    const categories = Object.keys(monthlyCategoryExpenses);
    const amounts = Object.values(monthlyCategoryExpenses);
    const total = amounts.reduce((sum, val) => sum + val, 0);
    
    if (monthlyChartInstance) {
        monthlyChartInstance.destroy();
    }
    
    if (total === 0) {
        ctx.canvas.style.display = 'none';
        return;
    } else {
        ctx.canvas.style.display = 'block';
    }
    
    monthlyChartInstance = new Chart(ctx, {
        type: 'pie',
        data: {
            labels: categories,
            datasets: [{
                data: amounts,
                backgroundColor: [
                    'rgba(255, 99, 132, 0.8)',  // Housing
                    'rgba(54, 162, 235, 0.8)',   // Groceries
                    'rgba(255, 206, 86, 0.8)',   // Transportation
                    'rgba(75, 192, 192, 0.8)',   // Shopping
                    'rgba(153, 102, 255, 0.8)'   // Other
                ],
                borderColor: [
                    'rgba(255, 99, 132, 1)',
                    'rgba(54, 162, 235, 1)',
                    'rgba(255, 206, 86, 1)',
                    'rgba(75, 192, 192, 1)',
                    'rgba(153, 102, 255, 1)'
                ],
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            plugins: {
                legend: {
                    position: 'top',
                },
                title: {
                    display: true,
                    text: 'Monthly Expenses by Category (January 2025)'
                },
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            const value = context.parsed;
                            const percentage = ((value / total) * 100).toFixed(2);
                            return `${context.label}: INR ${value.toFixed(2)} (${percentage}%)`;
                        }
                    }
                }
            }
        }
    });
}
function updateMonthlyCategories() {
  monthlyCategoryExpenses = { Housing: 0, Groceries: 0, Transportation: 0, Shopping: 0, Other: 0 };
    Object.values(expensesByDate).forEach(dayExpenses => {
        dayExpenses.forEach(exp => {
            if (monthlyCategoryExpenses.hasOwnProperty(exp.category)) {
                monthlyCategoryExpenses[exp.category] += exp.amount;
            }
        });
    });
}
async function loadInitialData() {
  try {
    const response = await fetch('/monthly_expenditure_january', {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' }
    });
    if (response.status === 401) {
      window.location.href = '/login';
      return;
    }
    if (!response.ok) throw new Error('Failed to load expenses');
    const data = await response.json();
    expensesByDate = data.expensesByDate || {};
    
    // Update categoryExpenseByDate
    categoryExpenseByDate = {};
    Object.keys(expensesByDate).forEach(dateKey => {
      categoryExpenseByDate[dateKey] = {};
      expensesByDate[dateKey].forEach(exp => {
        categoryExpenseByDate[dateKey][exp.category] = 
          (categoryExpenseByDate[dateKey][exp.category] || 0) + exp.amount;
      });
    });
    updateMonthlyCategories();
    renderMonthlyChart();
    monthlyTotal.textContent = `Total expenditure for the Month of January : INR ${data.monthlyTotal.toFixed(2)}`;
  } catch (error) {
    console.error('Error loading initial expenses:', error);
    monthlyTotal.textContent = 'January Total: INR 0';
    alert('Failed to load expenses. Please try again.');
  }
}

loadInitialData();

    // Cell click event
    cells.forEach(cell => {
  cell.addEventListener('click', async function() {
    const day = this.textContent.trim().padStart(2, '0');
    const dateKey = `2025-1-${day}`;
    modalTitle.textContent = `January ${day}, 2025`;
    modal.classList.add('show');

    try {
      const response = await fetch(`/monthly_expenditure_january?date=${dateKey}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
      });
      if (response.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!response.ok) throw new Error('Failed to load daily expenses');
      const data = await response.json();
      
      expensesByDate[dateKey] = data.expenses || [];
      
      categoryExpenseByDate[dateKey] = {};
      data.expenses.forEach(exp => {
        categoryExpenseByDate[dateKey][exp.category] = 
          (categoryExpenseByDate[dateKey][exp.category] || 0) + exp.amount;
      });

      expenseTableBody.innerHTML = '';
      data.expenses.forEach(expense => {
        const newRow = document.createElement('tr');
        newRow.innerHTML = `
          <td>${expense.category}</td>
          <td>INR ${expense.amount.toFixed(2)}</td>
        `;
        expenseTableBody.appendChild(newRow);
      });
      
      totalExpense.textContent = `Total Expense: INR ${data.dailyTotal.toFixed(2)}`;
      monthlyTotal.textContent = `January Total: INR ${data.monthlyTotal.toFixed(2)}`;
    } catch (error) {
      console.error('Error loading daily expenses:', error);
      expenseTableBody.innerHTML = '';
      totalExpense.textContent = 'Total Expense: INR 0';
      monthlyTotal.textContent = 'January Total: INR 0';
      alert('Failed to load daily expenses.');
    }
  });
});

  // Expense form submit event
  expenseForm.addEventListener('submit', async function(event) {
  event.preventDefault();
  const category = document.getElementById('expenseCategory').value;
  const amount = parseFloat(document.getElementById('expenseAmount').value);
  const day = modalTitle.textContent.split(' ')[1].replace(',', '').padStart(2, '0');
  const dateKey = `2025-1-${day}`;

  if (isNaN(amount) || amount <= 0) {
    alert('Please enter a valid positive amount');
    return;
  }

  try {
    const response = await fetch('/monthly_expenditure_january', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, amount, dateKey })
    });
    if (response.status === 401) {
      window.location.href = '/login';
      return;
    }
    if (!response.ok) throw new Error('Failed to add expense');
    const data = await response.json();
    if (!data.success) throw new Error(data.error || 'Unknown error');

    expensesByDate[dateKey] = data.expenses;

    categoryExpenseByDate[dateKey] = {};
    data.expenses.forEach(exp => {
      categoryExpenseByDate[dateKey][exp.category] = 
        (categoryExpenseByDate[dateKey][exp.category] || 0) + exp.amount;
    });
    // Add this: Update monthly categories and re-render chart
    updateMonthlyCategories();
    renderMonthlyChart();
    expenseTableBody.innerHTML = '';
    data.expenses.forEach(expense => {
      const newRow = document.createElement('tr');
      newRow.innerHTML = `
        <td>${expense.category}</td>
        <td>INR ${expense.amount.toFixed(2)}</td>
      `;
      expenseTableBody.appendChild(newRow);
    });

    totalExpense.textContent = `Total Expense: INR ${data.dailyTotal.toFixed(2)}`;
    monthlyTotal.textContent = `January Total: INR ${data.monthlyTotal.toFixed(2)}`;

    document.getElementById('expenseAmount').value = '';
  } catch (error) {
    console.error('Error adding expense:', error);
    alert('Failed to add expense. Please try again.');
  }
});

    // Modal close logic
    function hideModal() {
        modal.classList.remove('show');
    }

    closeModalButton.addEventListener('click', hideModal);

    modal.addEventListener('click', function(event) {
        if (event.target === modal) hideModal();
    });    

});
