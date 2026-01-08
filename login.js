
document.addEventListener("DOMContentLoaded", () => {
  const form = document.querySelector("form");
  const email = document.getElementById("email");
  const password = document.getElementById("password");
  
  form.addEventListener("submit", async function (event) {
    // Prevent form submission by default
    event.preventDefault();

    if (email.value.trim() === "" || password.value.trim() === "") {
      alert("⚠️ Please enter email and password");
      return;
    }
    try{
      const response = await fetch("http://localhost:3000/login", {
        method : "POST",
        headers : { "Content-Type" : "application/json"},
        body : JSON.stringify({ email : email.value ,password : password.value})
      });
      const data = await response.json();
      if(response.ok){
        alert("Login Successful!");
        window.location.href = "/Home_Page.html";
      }
      else {
        alert(data.message || "Login failed , please enter correct credentials");
      }
    } catch(error){
      alert("An error occurred. Please check your connection.");
    }
  });
});


