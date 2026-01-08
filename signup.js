
document.addEventListener("DOMContentLoaded" , () => {
    const signup_form = document.querySelector("form");
    signup_form.addEventListener("submit" , async (e) => {
        e.preventDefault();
        const fullName = document.getElementById("fullName").value;
        const email = document.getElementById("emailid").value;
        const password = document.getElementById("password").value;
        if(!fullName|| !email || !password){
            alert("Please fill all the fields");
            return;
        }
        if(!email.includes("@")){
            alert("Please enter a valid email id");
            return;
        }
        if(password.length < 8){
            alert("Password should be atleast 8 characters long");
            return;
        }
        try {
            const response = await  fetch("/signup" , {
                method : "POST" , 
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ fullName , email, password })
            });
            const data = await response.json();
            if (response.ok) {
            alert("Signup successful! Redirecting to login...");
            window.location.href = "/login.html";
            }
            else {
                alert(data.message || "Signup falied , please try again");
            }
        } catch(error){
            alert("An error occurred. Please check your connection.");
        }
    });
});